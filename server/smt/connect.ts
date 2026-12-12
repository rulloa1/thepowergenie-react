import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SMT_HOMEOWNER_CONSENT_TEXT } from '../../shared/types.js';
import { readMeterRequest } from '../../src/lib/esiId.js';
import type { SmtStatus } from '../../src/lib/smt.js';
import {
  SMT_CONNECT_TOKEN_DAYS,
  meterEnding,
  validStatusToken,
  type SmtConnectResult,
  type SmtConnectStarted,
} from '../../src/lib/smtConnect.js';
import { summarizeMonthly, type MonthlyRow } from '../../src/lib/usage.js';
import { assertSameOrigin, clientIp, honeypotTripped, HttpError, isRecord, json, readWebJson } from '../http.js';
import { enforceRateLimit } from '../rate-limit.js';
import { supabaseConfig, supabaseFetch } from '../supabase.js';
import { requestAgreementStatus, requestMonthlyUsage, requestNewAgreement } from './client.js';
import { readSmtConfig, type SmtConfig } from './config.js';

/**
 * Public, self-serve Smart Meter Texas flow for /usage.
 *
 * 1. POST smt-connect: the homeowner sends ESI ID, meter number, email and
 *    consent. We ask SMT for a new Energy Data Sharing Agreement right away,
 *    so SMT emails them, and we hand the browser a random status token.
 * 2. POST smt-connect-status: the browser sends the token. We check the
 *    agreement with SMT (at most once a minute per request). Once it is
 *    active, we pull 12 months of monthly usage, save it, and return it.
 *
 * Privacy: ESI IDs and emails are never logged and never sent back to the
 * browser. Supabase errors are logged by status code only, because a
 * PostgREST error body can echo the values that failed.
 */

const MINUTE_MS = 60 * 1000;
const TEN_MINUTES = 10 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const STATUS_RECHECK_MS = MINUTE_MS;
const MONTHLY_RESYNC_MS = 12 * 60 * MINUTE_MS;
const DUPLICATE_WINDOW_MS = DAY_MS;

type ConnectRow = {
  id: string;
  status: SmtStatus;
  esi_id: string;
  smt_agreement_number: string | null;
  last_checked_at: string | null;
  monthly_synced_at: string | null;
  created_at: string;
};

const CONNECT_SELECT = 'id,status,esi_id,smt_agreement_number,last_checked_at,monthly_synced_at,created_at';

export function hashStatusToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function newStatusToken(): string {
  return randomBytes(32).toString('base64url');
}

function esiBucket(esiId: string): string {
  return createHash('sha256').update(`smt-esi:${esiId}`, 'utf8').digest('hex').slice(0, 24);
}

async function rest(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; json: unknown }> {
  try {
    supabaseConfig();
  } catch {
    throw new HttpError(503, 'Usage lookup is not set up yet. Please call us instead.');
  }
  const response = await supabaseFetch(path, init);
  const text = await response.text().catch(() => '');
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = null;
    }
  }
  return { ok: response.ok, status: response.status, json: body };
}

function readRow(value: unknown): ConnectRow | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.esi_id !== 'string') return null;
  const status = typeof value.status === 'string' ? value.status : 'requested';
  const known: SmtStatus[] = ['pending_setup', 'requested', 'approved', 'expired', 'failed'];
  return {
    id: value.id,
    status: known.includes(status as SmtStatus) ? status as SmtStatus : 'requested',
    esi_id: value.esi_id,
    smt_agreement_number: typeof value.smt_agreement_number === 'string' || typeof value.smt_agreement_number === 'number'
      ? String(value.smt_agreement_number)
      : null,
    last_checked_at: typeof value.last_checked_at === 'string' ? value.last_checked_at : null,
    monthly_synced_at: typeof value.monthly_synced_at === 'string' ? value.monthly_synced_at : null,
    created_at: typeof value.created_at === 'string' ? value.created_at : new Date().toISOString(),
  };
}

async function patchRow(id: string, patch: Record<string, unknown>): Promise<void> {
  const result = await rest(`/rest/v1/smt_authorizations?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify(patch),
  });
  if (!result.ok) console.error('smt_connect_update_failed', result.status);
}

async function recentRequestExists(esiId: string): Promise<boolean> {
  const params = new URLSearchParams({
    select: 'id',
    esi_id: `eq.${esiId}`,
    source: 'eq.homeowner',
    created_at: `gte.${new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString()}`,
    limit: '1',
  });
  params.append('status', 'in.(pending_setup,requested)');
  const result = await rest(`/rest/v1/smt_authorizations?${params.toString()}`);
  if (!result.ok) {
    console.error('smt_connect_lookup_failed', result.status);
    if (result.status === 404 || result.status === 400) {
      throw new HttpError(503, 'Usage lookup is not set up yet. Please call us instead.');
    }
    throw new HttpError(502, 'We could not save that just now. Please try again.');
  }
  return Array.isArray(result.json) && result.json.length > 0;
}

async function loadMonthly(authorizationId: string): Promise<MonthlyRow[]> {
  const params = new URLSearchParams({
    select: 'period_start,period_end,kwh',
    authorization_id: `eq.${authorizationId}`,
    order: 'period_start.desc',
    limit: '24',
  });
  const result = await rest(`/rest/v1/smt_usage_monthly?${params.toString()}`);
  if (!result.ok || !Array.isArray(result.json)) {
    if (!result.ok) console.error('smt_connect_usage_read_failed', result.status);
    return [];
  }
  const rows: MonthlyRow[] = [];
  for (const item of result.json) {
    if (!isRecord(item) || typeof item.period_start !== 'string' || typeof item.period_end !== 'string') continue;
    const kwh = Number(item.kwh);
    if (!Number.isFinite(kwh)) continue;
    rows.push({ periodStart: item.period_start, periodEnd: item.period_end, kwh });
  }
  return summarizeMonthly(rows).rows;
}

async function saveMonthly(row: ConnectRow, monthly: MonthlyRow[]): Promise<boolean> {
  if (monthly.length === 0) return true;
  const result = await rest('/rest/v1/smt_usage_monthly?on_conflict=authorization_id,period_start,period_end', {
    method: 'POST',
    headers: { 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(monthly.map((item) => ({
      authorization_id: row.id,
      esi_id: row.esi_id,
      period_start: item.periodStart,
      period_end: item.periodEnd,
      kwh: item.kwh,
    }))),
  });
  if (!result.ok) console.error('smt_connect_usage_save_failed', result.status);
  return result.ok;
}

function olderThan(iso: string | null, ms: number, now: number): boolean {
  if (!iso) return true;
  const at = Date.parse(iso);
  return !Number.isFinite(at) || now - at >= ms;
}

function toResult(
  row: Pick<ConnectRow, 'status' | 'esi_id' | 'last_checked_at'>,
  monthly: MonthlyRow[],
  extra: { message?: string | null; smtConfigured: boolean; asyncDelivery?: boolean },
): SmtConnectResult {
  return {
    status: row.status,
    meterEnding: meterEnding(row.esi_id),
    monthly,
    message: extra.message ?? null,
    smtConfigured: extra.smtConfigured,
    asyncDelivery: Boolean(extra.asyncDelivery),
    checkedAt: row.last_checked_at,
  };
}

/** POST /api/assistant?route=smt-connect */
export async function handleSmtConnect(request: Request): Promise<Response> {
  assertSameOrigin(request);
  const ip = clientIp(request);
  enforceRateLimit(`smt-connect:${ip}`, 5, TEN_MINUTES);
  const body = await readWebJson(request, 4_000);
  if (!isRecord(body)) throw new HttpError(400, 'Invalid request.');
  if (honeypotTripped(body.pg_leave_blank)) throw new HttpError(400, 'Please try that again.');

  const parsed = readMeterRequest({
    esiId: body.esiId,
    meterNumber: body.meterNumber,
    email: body.email,
    consent: body.consent === true,
  }, '');
  if (!parsed.ok) throw new HttpError(400, parsed.message);
  if (!parsed.value) throw new HttpError(400, 'Enter the ESI ID, meter number and email from your electric bill.');
  const meter = parsed.value;
  const email = meter.email.trim().toLowerCase();

  // One Smart Meter Texas email per meter per day keeps the form from being
  // used to flood someone's inbox.
  enforceRateLimit(`smt-connect-esi:${esiBucket(meter.esiId)}`, 2, DUPLICATE_WINDOW_MS);
  if (await recentRequestExists(meter.esiId)) {
    throw new HttpError(
      429,
      'We already asked Smart Meter Texas about this meter today. Check your inbox and spam folder for their email, or try again tomorrow.',
    );
  }

  const config = readSmtConfig();
  const now = new Date().toISOString();
  let status: SmtStatus = 'pending_setup';
  let agreementNumber: string | null = null;
  let transId: string | null = null;
  let note: string | null = null;
  if (config) {
    try {
      const created = await requestNewAgreement(config, { ...meter, email });
      status = created.status;
      agreementNumber = created.agreementNumber;
      transId = created.transId;
      note = created.error;
    } catch (error) {
      console.error('smt_connect_agreement_failed', error instanceof Error ? error.name : 'error');
      // Leave it for the daily refresh to send.
      status = 'pending_setup';
      note = 'Smart Meter Texas could not be reached. The daily refresh will try again.';
    }
  }

  const token = newStatusToken();
  const row = {
    id: randomUUID(),
    appointment_id: null,
    source: 'homeowner',
    esi_id: meter.esiId,
    meter_number: meter.meterNumber,
    customer_email: email,
    consent_at: now,
    consent_text: SMT_HOMEOWNER_CONSENT_TEXT,
    status,
    smt_agreement_number: agreementNumber,
    smt_trans_id: transId,
    sync_note: note,
    last_error: note,
    last_checked_at: config ? now : null,
    status_token_hash: hashStatusToken(token),
  };
  const saved = await rest('/rest/v1/smt_authorizations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify(row),
  });
  if (!saved.ok) {
    console.error('smt_connect_save_failed', saved.status);
    // An agreement may already be on its way, so say so instead of a bare error.
    throw new HttpError(
      502,
      status === 'requested'
        ? 'Smart Meter Texas is emailing you, but we could not save the request on our side. Please call us so we can finish it.'
        : 'We could not save that just now. Please try again.',
    );
  }

  const started: SmtConnectStarted = {
    ...toResult(
      { status, esi_id: meter.esiId, last_checked_at: row.last_checked_at },
      [],
      { smtConfigured: Boolean(config), message: status === 'failed' ? note : null },
    ),
    token,
  };
  return json(started);
}

/** POST /api/assistant?route=smt-connect-status. The token rides in the body, not the URL, so it stays out of access logs. */
export async function handleSmtConnectStatus(request: Request): Promise<Response> {
  assertSameOrigin(request);
  enforceRateLimit(`smt-connect-status:${clientIp(request)}`, 60, TEN_MINUTES);
  const body = await readWebJson(request, 1_000);
  const token = isRecord(body) ? validStatusToken(body.token) : null;
  if (!token) throw new HttpError(400, 'That link is not valid. Send the form again.');

  const params = new URLSearchParams({
    select: CONNECT_SELECT,
    status_token_hash: `eq.${hashStatusToken(token)}`,
    limit: '1',
  });
  const found = await rest(`/rest/v1/smt_authorizations?${params.toString()}`);
  if (!found.ok) {
    console.error('smt_connect_status_read_failed', found.status);
    throw new HttpError(502, 'We could not check that just now. Please try again.');
  }
  let row = Array.isArray(found.json) ? readRow(found.json[0]) : null;
  const nowMs = Date.now();
  if (!row || olderThan(row.created_at, SMT_CONNECT_TOKEN_DAYS * DAY_MS, nowMs)) {
    throw new HttpError(404, 'We could not find that request. Send the form again.');
  }

  const config = readSmtConfig();
  let message: string | null = null;
  let asyncDelivery = false;
  if (config) {
    const checked = await refreshFromSmt(config, row, nowMs);
    row = checked.row;
    message = checked.message;
    asyncDelivery = checked.asyncDelivery;
  }
  const monthly = row.status === 'approved' || row.status === 'expired' ? await loadMonthly(row.id) : [];
  return json(toResult(row, monthly, { smtConfigured: Boolean(config), message, asyncDelivery }));
}

async function refreshFromSmt(
  config: SmtConfig,
  start: ConnectRow,
  nowMs: number,
): Promise<{ row: ConnectRow; message: string | null; asyncDelivery: boolean }> {
  let row = { ...start };
  let message: string | null = null;
  let asyncDelivery = false;
  try {
    if (row.status === 'requested' && row.smt_agreement_number && olderThan(row.last_checked_at, STATUS_RECHECK_MS, nowMs)) {
      const checked = await requestAgreementStatus(config, row.smt_agreement_number);
      const checkedAt = new Date(nowMs).toISOString();
      row = { ...row, status: checked.error ? row.status : checked.status, last_checked_at: checkedAt };
      await patchRow(row.id, {
        status: row.status,
        last_checked_at: checkedAt,
        sync_note: checked.error,
        last_error: checked.error,
      });
    }
    if (row.status === 'approved' && olderThan(row.monthly_synced_at, MONTHLY_RESYNC_MS, nowMs)) {
      const end = new Date(nowMs);
      const begin = new Date(nowMs - 365 * DAY_MS);
      const monthly = await requestMonthlyUsage(config, row.esi_id, begin, end);
      if (monthly.error) {
        message = 'Smart Meter Texas approved sharing, but has not sent the usage yet. Check back in a little while.';
        await patchRow(row.id, { sync_note: monthly.error, last_error: monthly.error });
      } else if (monthly.asyncDelivery) {
        asyncDelivery = true;
        message = 'Smart Meter Texas is preparing your usage. Check back in a little while.';
      } else if (await saveMonthly(row, summarizeMonthly(monthly.rows).rows)) {
        const syncedAt = new Date(nowMs).toISOString();
        row = { ...row, monthly_synced_at: syncedAt };
        await patchRow(row.id, { monthly_synced_at: syncedAt, sync_note: null, last_error: null });
      }
    }
  } catch (error) {
    console.error('smt_connect_refresh_failed', error instanceof Error ? error.name : 'error');
    message = 'Smart Meter Texas could not be reached just now. Try again in a few minutes.';
  }
  return { row, message, asyncDelivery };
}
