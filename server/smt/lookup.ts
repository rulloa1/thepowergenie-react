import { randomUUID } from 'node:crypto';
import { SMT_CONSENT_TEXT, type UsageMonth } from '../../shared/types.js';
import { validateEsiId, validateMeterNumber } from '../../src/lib/esiId.js';
import { summarizeMonthly, type MonthlyRow, type UsageSummary } from '../../src/lib/usage.js';
import type { SmtStatus } from '../../src/lib/smt.js';
import { assertSameOrigin, HttpError, isRecord, json, readWebJson } from '../http.js';
import { requireHubMember } from '../hub-member.js';
import { enforceRateLimit } from '../rate-limit.js';
import { insertReturning, patchRows, selectOne, selectRows, upsertRow } from '../workflow/db.js';
import { runLead } from '../workflow/engine.js';
import { requestAgreementStatus, requestMonthlyUsage, requestNewAgreement } from './client.js';
import { readSmtConfig } from './config.js';

const TEN_MINUTES = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type CustomerRow = {
  id: string;
  customer_name: string | null;
  esiid: string | null;
  meter_number: string | null;
  email: string | null;
  usage_history: UsageMonth[] | null;
};

type AuthRow = {
  id: string;
  status: SmtStatus;
  esi_id: string;
  smt_agreement_number: string | null;
  meter_number: string | null;
  customer_email: string | null;
  sync_note: string | null;
  last_error: string | null;
  last_checked_at: string | null;
};

type MonthlyDbRow = {
  period_start: string;
  period_end: string;
  kwh: number;
};

export type SmtLookupResponse = {
  esiId: string | null;
  meterNumber: string | null;
  email: string | null;
  authorization: {
    status: SmtStatus;
    agreementNumber: string | null;
    syncNote: string | null;
    lastCheckedAt: string | null;
  } | null;
  monthly: MonthlyRow[];
  usageHistory: UsageMonth[];
  summary: UsageSummary;
  totalKwh: number | null;
  source: 'smt' | 'bill_history' | 'none';
  smtConfigured: boolean;
  asyncDelivery: boolean;
  message: string | null;
};

function cleanEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 64 || !EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

function monthEndDate(year: number, month: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function usageHistoryToMonthlyRows(history: UsageMonth[] | null | undefined): MonthlyRow[] {
  if (!Array.isArray(history)) return [];
  const rows: MonthlyRow[] = [];
  for (const point of history) {
    if (!point || typeof point.month !== 'string' || typeof point.kwh !== 'number' || !Number.isFinite(point.kwh)) continue;
    const match = /^(\d{4})-(\d{2})$/.exec(point.month.trim());
    if (!match) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) continue;
    rows.push({
      periodStart: `${match[1]}-${match[2]}-01`,
      periodEnd: monthEndDate(year, month),
      kwh: Math.round(point.kwh * 10) / 10,
    });
  }
  return summarizeMonthly(rows).rows;
}

export function monthlyRowsToUsageHistory(rows: MonthlyRow[]): UsageMonth[] {
  const byMonth = new Map<string, number>();
  for (const row of summarizeMonthly(rows).rows) {
    const month = row.periodStart.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month) || !Number.isFinite(row.kwh) || row.kwh < 0) continue;
    byMonth.set(month, Math.round(row.kwh));
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([month, kwh]) => ({ month, kwh }));
}

function buildResponse(input: {
  esiId: string | null;
  meterNumber: string | null;
  email: string | null;
  auth: AuthRow | null;
  smtRows: MonthlyRow[];
  billHistory: UsageMonth[] | null;
  smtConfigured: boolean;
  asyncDelivery?: boolean;
  message?: string | null;
}): SmtLookupResponse {
  const smtSummary = summarizeMonthly(input.smtRows);
  const fromSmt = smtSummary.rows.length > 0;
  const fallbackRows = fromSmt ? [] : usageHistoryToMonthlyRows(input.billHistory);
  const effectiveSummary = fromSmt ? smtSummary : summarizeMonthly(fallbackRows);
  const usageHistory = monthlyRowsToUsageHistory(effectiveSummary.rows);
  const totalKwh = effectiveSummary.rows.length
    ? Math.round(effectiveSummary.rows.reduce((sum, row) => sum + row.kwh, 0))
    : null;
  return {
    esiId: input.esiId,
    meterNumber: input.meterNumber ?? input.auth?.meter_number ?? null,
    email: input.email ?? input.auth?.customer_email ?? null,
    authorization: input.auth
      ? {
          status: input.auth.status,
          agreementNumber: input.auth.smt_agreement_number,
          syncNote: input.auth.sync_note,
          lastCheckedAt: input.auth.last_checked_at,
        }
      : null,
    monthly: effectiveSummary.rows,
    usageHistory,
    summary: effectiveSummary,
    totalKwh,
    source: fromSmt ? 'smt' : effectiveSummary.rows.length > 0 ? 'bill_history' : 'none',
    smtConfigured: input.smtConfigured,
    asyncDelivery: Boolean(input.asyncDelivery),
    message: input.message ?? null,
  };
}

async function loadCustomer(customerId: string): Promise<CustomerRow> {
  if (!ID_RE.test(customerId)) throw new HttpError(400, 'Invalid customer id.');
  const row = await selectOne<CustomerRow>(
    'powergenie_customers',
    { id: `eq.${customerId}` },
    'id,customer_name,esiid,meter_number,email,usage_history',
  );
  if (!row) throw new HttpError(404, 'That customer was not found.');
  return row;
}

async function loadAuthorization(esiId: string): Promise<AuthRow | null> {
  try {
    const rows = await selectRows<AuthRow>(
      'smt_authorizations',
      { esi_id: `eq.${esiId}` },
      {
        select: 'id,status,esi_id,smt_agreement_number,meter_number,customer_email,sync_note,last_error,last_checked_at',
        order: 'created_at.desc',
        limit: 1,
      },
    );
    return rows[0] ?? null;
  } catch (error) {
    if (error instanceof HttpError && error.status === 503) return null;
    throw error;
  }
}

async function loadCachedMonthly(esiId: string): Promise<MonthlyRow[]> {
  try {
    const rows = await selectRows<MonthlyDbRow>(
      'smt_usage_monthly',
      { esi_id: `eq.${esiId}` },
      { select: 'period_start,period_end,kwh', order: 'period_start.desc', limit: 24 },
    );
    return rows.map((row) => ({
      periodStart: row.period_start,
      periodEnd: row.period_end,
      kwh: Number(row.kwh),
    }));
  } catch (error) {
    if (error instanceof HttpError && error.status === 503) return [];
    throw error;
  }
}

async function findMatchingCustomerHistory(esiId: string): Promise<UsageMonth[] | null> {
  try {
    const rows = await selectRows<{ usage_history: UsageMonth[] | null }>(
      'powergenie_customers',
      { esiid: `eq.${esiId}` },
      { select: 'usage_history', order: 'updated_at.desc', limit: 5 },
    );
    return rows.find((row) => Array.isArray(row.usage_history) && row.usage_history.length > 0)?.usage_history ?? null;
  } catch (error) {
    if (error instanceof HttpError && error.status === 503) return null;
    throw error;
  }
}

async function ensureAppointmentAuth(
  esiId: string,
  meterNumber: string,
  email: string,
  agreement: { status: SmtStatus; agreementNumber: string | null; transId: string | null; note: string | null },
): Promise<AuthRow | null> {
  const existing = await loadAuthorization(esiId);
  const now = new Date().toISOString();
  if (existing) {
    await patchRows(
      'smt_authorizations',
      { id: `eq.${existing.id}` },
      {
        status: agreement.status,
        smt_agreement_number: agreement.agreementNumber ?? existing.smt_agreement_number,
        smt_trans_id: agreement.transId,
        sync_note: agreement.note,
        last_error: agreement.note,
        last_checked_at: now,
      },
    ).catch(() => 0);
    return {
      ...existing,
      status: agreement.status,
      smt_agreement_number: agreement.agreementNumber ?? existing.smt_agreement_number,
      sync_note: agreement.note,
      last_error: agreement.note,
      last_checked_at: now,
    };
  }

  try {
    const appointments = await selectRows<{ id: string }>(
      'hub_appointments',
      { email: `eq.${email}`, status: 'eq.booked' },
      { select: 'id', order: 'created_at.desc', limit: 3 },
    );
    for (const appt of appointments) {
      const taken = await selectOne<{ id: string }>('smt_authorizations', { appointment_id: `eq.${appt.id}` }, 'id');
      if (taken) continue;
      const inserted = await insertReturning<AuthRow>('smt_authorizations', {
        id: randomUUID(),
        appointment_id: appt.id,
        esi_id: esiId,
        meter_number: meterNumber,
        customer_email: email,
        consent_at: now,
        consent_text: SMT_CONSENT_TEXT,
        status: agreement.status,
        smt_agreement_number: agreement.agreementNumber,
        smt_trans_id: agreement.transId,
        sync_note: agreement.note,
        last_error: agreement.note,
        last_checked_at: now,
      }, true);
      if (inserted) return inserted;
    }
  } catch {
    // Linking to hub_appointments is optional; lookup still returns SMT usage directly.
  }

  // No booked call to link to. Keep the agreement anyway, so its number and status
  // survive for the next lookup and the refresh job. Needs 20261212230000_smt_homeowner_requests.sql.
  try {
    return await insertReturning<AuthRow>('smt_authorizations', {
      id: randomUUID(),
      source: 'hub',
      esi_id: esiId,
      meter_number: meterNumber,
      customer_email: email,
      consent_at: now,
      consent_text: SMT_CONSENT_TEXT,
      status: agreement.status,
      smt_agreement_number: agreement.agreementNumber,
      smt_trans_id: agreement.transId,
      sync_note: agreement.note,
      last_error: agreement.note,
      last_checked_at: now,
    });
  } catch {
    return null;
  }
}

async function saveMonthlyToStore(authId: string, esiId: string, rows: MonthlyRow[]): Promise<void> {
  for (const item of rows) {
    await upsertRow(
      'smt_usage_monthly',
      {
        authorization_id: authId,
        esi_id: esiId,
        period_start: item.periodStart,
        period_end: item.periodEnd,
        kwh: item.kwh,
      },
      'authorization_id,period_start,period_end',
    ).catch(() => null);
  }
}

async function syncCustomerUsage(
  customer: CustomerRow,
  esiId: string,
  meterNumber: string | null,
  monthlyRows: MonthlyRow[],
): Promise<void> {
  const patch: Record<string, unknown> = {
    esiid: esiId,
    updated_at: new Date().toISOString(),
  };
  if (meterNumber) patch.meter_number = meterNumber;
  const usageHistory = monthlyRowsToUsageHistory(monthlyRows);
  if (usageHistory.length > 0) {
    const avg = Math.round(usageHistory.reduce((sum, point) => sum + point.kwh, 0) / usageHistory.length);
    patch.usage_history = usageHistory;
    patch.avg_monthly_kwh = avg;
  }
  await patchRows('powergenie_customers', { id: `eq.${customer.id}` }, patch).catch(() => 0);
  if (usageHistory.length > 0 || customer.esiid !== esiId) {
    await runLead(customer.id).catch(() => null);
  }
}

export async function handleSmtLookup(request: Request, url: URL): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') {
    throw new HttpError(405, 'Not allowed.');
  }

  const member = await requireHubMember(request);
  const config = readSmtConfig();
  const smtConfigured = Boolean(config);

  if (request.method === 'GET') {
    enforceRateLimit(`smt-read:${member.id}`, 120, TEN_MINUTES);
    const customerId = url.searchParams.get('customerId')?.trim() || '';
    const rawEsiId = url.searchParams.get('esiId')?.trim() || '';
    const customer = customerId ? await loadCustomer(customerId) : null;
    if (rawEsiId && !validateEsiId(rawEsiId)) {
      throw new HttpError(400, 'Enter the ESI ID from the bill. It is 17 to 22 digits.');
    }
    const esiId = validateEsiId(rawEsiId) || validateEsiId(customer?.esiid) || null;
    const auth = esiId ? await loadAuthorization(esiId) : null;
    const smtRows = esiId ? await loadCachedMonthly(esiId) : [];
    const billHistory = customer?.usage_history ?? (esiId && !smtRows.length ? await findMatchingCustomerHistory(esiId) : null);
    return json(
      buildResponse({
        esiId,
        meterNumber: customer?.meter_number ?? null,
        email: customer?.email ?? null,
        auth,
        smtRows,
        billHistory,
        smtConfigured,
      }),
    );
  }

  assertSameOrigin(request);
  enforceRateLimit(`smt-lookup:${member.id}`, 30, TEN_MINUTES);
  const body = await readWebJson(request, 8_000);
  if (!isRecord(body)) throw new HttpError(400, 'Invalid request.');

  const esiId = validateEsiId(body.esiId);
  if (!esiId) throw new HttpError(400, 'Enter the ESI ID from the bill. It is 17 to 22 digits.');

  const customerId = typeof body.customerId === 'string' && body.customerId.trim()
    ? body.customerId.trim()
    : typeof body.leadId === 'string' && body.leadId.trim()
      ? body.leadId.trim()
      : '';
  const customer = customerId ? await loadCustomer(customerId) : null;

  const rawMeter = typeof body.meterNumber === 'string' ? body.meterNumber.trim() : '';
  let meterNumber: string | null = customer?.meter_number ?? null;
  if (rawMeter) {
    const validMeter = validateMeterNumber(rawMeter);
    if (!validMeter) throw new HttpError(400, 'Enter a valid meter number from the bill.');
    meterNumber = validMeter;
  }

  const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
  let email: string | null = cleanEmail(customer?.email);
  if (rawEmail) {
    const validEmail = cleanEmail(rawEmail);
    if (!validEmail) throw new HttpError(400, 'Enter a valid customer email for Smart Meter Texas.');
    email = validEmail;
  }

  const consent = body.consent === true;
  let auth = await loadAuthorization(esiId);
  const effectiveMeter = meterNumber ?? auth?.meter_number ?? null;
  const effectiveEmail = email ?? cleanEmail(auth?.customer_email) ?? null;

  if (customer) {
    await patchRows('powergenie_customers', { id: `eq.${customer.id}` }, {
      esiid: esiId,
      ...(effectiveMeter ? { meter_number: effectiveMeter } : {}),
      updated_at: new Date().toISOString(),
    }).catch(() => 0);
  }

  let smtRows = await loadCachedMonthly(esiId);
  let asyncDelivery = false;
  let message: string | null = null;

  if (config) {
    if (auth?.smt_agreement_number && auth.status !== 'pending_setup') {
      const checked = await requestAgreementStatus(config, auth.smt_agreement_number);
      const checkedAt = new Date().toISOString();
      if (!checked.error) {
        auth = { ...auth, status: checked.status, last_checked_at: checkedAt, sync_note: null };
        await patchRows('smt_authorizations', { id: `eq.${auth.id}` }, {
          status: checked.status,
          sync_note: null,
          last_error: null,
          last_checked_at: checkedAt,
        }).catch(() => 0);
      }
    }

    const end = new Date();
    const start = new Date(end.getTime() - 365 * DAY_MS);
    const monthly = await requestMonthlyUsage(config, esiId, start, end);

    if (!monthly.error && !monthly.asyncDelivery && monthly.rows.length > 0) {
      smtRows = summarizeMonthly(monthly.rows).rows;
      if (auth?.id) {
        await saveMonthlyToStore(auth.id, esiId, monthly.rows);
        await patchRows('smt_authorizations', { id: `eq.${auth.id}` }, {
          status: 'approved',
          sync_note: null,
          last_error: null,
          last_checked_at: end.toISOString(),
        }).catch(() => 0);
        auth = { ...auth, status: 'approved', sync_note: null, last_checked_at: end.toISOString() };
      }
      if (customer) {
        await syncCustomerUsage(customer, esiId, effectiveMeter, smtRows);
      }
      message = `Loaded ${smtRows.length} month${smtRows.length === 1 ? '' : 's'} of Smart Meter Texas usage.`;
    } else if (monthly.asyncDelivery) {
      asyncDelivery = true;
      message = 'Smart Meter Texas accepted the usage request. Delivery arrives asynchronously via email.';
    } else if (
      consent &&
      effectiveMeter &&
      effectiveEmail &&
      (!auth || auth.status === 'pending_setup' || auth.status === 'failed' || auth.status === 'expired' || !auth.smt_agreement_number)
    ) {
      const created = await requestNewAgreement(config, {
        esiId,
        meterNumber: effectiveMeter,
        email: effectiveEmail,
        consent: true,
      });
      auth = await ensureAppointmentAuth(esiId, effectiveMeter, effectiveEmail, {
        status: created.status,
        agreementNumber: created.agreementNumber,
        transId: created.transId,
        note: created.error,
      }) ?? {
        id: auth?.id ?? 'pending',
        status: created.status,
        esi_id: esiId,
        smt_agreement_number: created.agreementNumber,
        meter_number: effectiveMeter,
        customer_email: effectiveEmail,
        sync_note: created.error,
        last_error: created.error,
        last_checked_at: end.toISOString(),
      };
      message = created.error
        ? created.error
        : created.agreementNumber
          ? `Smart Meter Texas agreement #${created.agreementNumber} sent to ${effectiveEmail}. Once approved, click Fetch 12-month usage again.`
          : `Smart Meter Texas agreement requested for ${effectiveEmail}. Once approved, click Fetch 12-month usage again.`;
    } else {
      message = monthly.error || 'No monthly readings were returned for this ESI ID yet.';
      if (customer && smtRows.length > 0) {
        await syncCustomerUsage(customer, esiId, effectiveMeter, smtRows);
      }
    }
  } else {
    if (customer && smtRows.length > 0) {
      await syncCustomerUsage(customer, esiId, effectiveMeter, smtRows);
      message = `Loaded ${smtRows.length} cached Smart Meter Texas months.`;
    } else if (!smtRows.length) {
      const cachedBill = customer?.usage_history ?? (await findMatchingCustomerHistory(esiId));
      if (cachedBill?.length) {
        message = 'Loaded saved 12-month usage history on file. Live Smart Meter Texas credentials are not configured on this server.';
      } else {
        message = 'ESI ID saved. Live Smart Meter Texas lookup needs SMT_USERNAME, SMT_PASSWORD, SMT_REQUESTOR_ID, SMT_DUNS, and SMT_API_TOKEN configured on the server.';
      }
    }
  }

  const billHistory = smtRows.length > 0
    ? null
    : (customer?.usage_history ?? (await findMatchingCustomerHistory(esiId)));

  return json(
    buildResponse({
      esiId,
      meterNumber: effectiveMeter,
      email: effectiveEmail,
      auth,
      smtRows,
      billHistory,
      smtConfigured,
      asyncDelivery,
      message,
    }),
  );
}
