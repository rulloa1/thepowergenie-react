import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SMT_HOMEOWNER_CONSENT_TEXT } from '../../shared/types.js';
import { validateEsiId, validateMeterNumber } from '../../src/lib/esiId.js';
import { summarizeMonthly, type MonthlyRow } from '../../src/lib/usage.js';
import type { SmtStatus } from '../../src/lib/smt.js';
import { assertSameOrigin, clientIp, honeypotTripped, HttpError, isRecord, json, readWebJson } from '../http.js';
import { enforceRateLimit } from '../rate-limit.js';
import { insertReturning, patchRows, selectOne, selectRows, upsertRow } from '../workflow/db.js';
import { requestAgreementStatus, requestMonthlyUsage, requestNewAgreement } from './client.js';
import { readSmtConfig } from './config.js';

/**
 * Public homeowner flow for /usage.
 *
 * POST: the homeowner enters ESI ID, meter number and email, and agrees.
 *       We save the consent, ask Smart Meter Texas for an Energy Data Agreement,
 *       and hand back a private status link. SMT emails the homeowner to approve.
 * GET:  the status link checks the agreement with SMT. Once it is active we pull
 *       12 months of monthly usage, save it in smt_usage_monthly, and show it.
 *
 * Without SMT credentials the request is saved as pending_setup. The daily
 * /api/smt/refresh job sends it once credentials are configured.
 */

const TEN_MINUTES = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RECHECK_MS = 60 * 1000;
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type ShareRow = {
  id: string;
  status: SmtStatus;
  esi_id: string;
  smt_agreement_number: string | null;
  meter_number: string | null;
  customer_email: string | null;
  sync_note: string | null;
  last_checked_at: string | null;
};

/** What the homeowner sees. "waiting" means the request is saved but not yet sent to SMT. */
export type ShareStatus = 'waiting' | 'check_email' | 'approved' | 'expired' | 'failed';

export type SmtShareResponse = {
  token?: string;
  status: ShareStatus;
  esiLast4: string;
  monthly: MonthlyRow[];
  averageKwh: number | null;
  totalKwh: number | null;
  usageDelayed: boolean;
};

const SELECT = 'id,status,esi_id,smt_agreement_number,meter_number,customer_email,sync_note,last_checked_at';

export function hashShareToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function shareStatus(status: SmtStatus): ShareStatus {
  if (status === 'requested') return 'check_email';
  if (status === 'approved') return 'approved';
  if (status === 'expired') return 'expired';
  if (status === 'failed') return 'failed';
  return 'waiting';
}

function cleanEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 64 || !EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

function stale(lastCheckedAt: string | null, now: number): boolean {
  if (!lastCheckedAt) return true;
  const at = Date.parse(lastCheckedAt);
  return !Number.isFinite(at) || now - at >= RECHECK_MS;
}

function respond(row: ShareRow, monthly: MonthlyRow[], extra: { token?: string; usageDelayed?: boolean } = {}): Response {
  const summary = summarizeMonthly(monthly);
  const totalKwh = summary.rows.length
    ? Math.round(summary.rows.reduce((sum, item) => sum + item.kwh, 0))
    : null;
  const body: SmtShareResponse = {
    ...(extra.token ? { token: extra.token } : {}),
    status: shareStatus(row.status),
    esiLast4: row.esi_id.slice(-4),
    monthly: summary.rows,
    averageKwh: summary.averageKwh,
    totalKwh,
    usageDelayed: Boolean(extra.usageDelayed),
  };
  return json(body);
}

/** The table or the 20261212230000 migration is missing. */
function notReady(error: unknown): boolean {
  return error instanceof HttpError && error.status === 503;
}

async function loadMonthly(authorizationId: string): Promise<MonthlyRow[]> {
  const rows = await selectRows<{ period_start: string; period_end: string; kwh: number }>(
    'smt_usage_monthly',
    { authorization_id: `eq.${authorizationId}` },
    { select: 'period_start,period_end,kwh', order: 'period_start.desc', limit: 24 },
  );
  return rows.map((row) => ({ periodStart: row.period_start, periodEnd: row.period_end, kwh: Number(row.kwh) }));
}

async function saveMonthly(row: ShareRow, monthly: MonthlyRow[]): Promise<void> {
  for (const item of monthly) {
    await upsertRow(
      'smt_usage_monthly',
      {
        authorization_id: row.id,
        esi_id: row.esi_id,
        period_start: item.periodStart,
        period_end: item.periodEnd,
        kwh: item.kwh,
      },
      'authorization_id,period_start,period_end',
    ).catch(() => undefined);
  }
}

export async function handleSmtShare(request: Request, url: URL): Promise<Response> {
  if (request.method === 'POST') return createShare(request);
  if (request.method === 'GET') return readShare(request, url);
  throw new HttpError(405, 'Not allowed.');
}

async function createShare(request: Request): Promise<Response> {
  assertSameOrigin(request);
  enforceRateLimit(`smt-share:${clientIp(request)}`, 5, TEN_MINUTES);
  const body = await readWebJson(request, 4_000);
  if (!isRecord(body)) throw new HttpError(400, 'Invalid request.');
  if (honeypotTripped(body.pg_leave_blank)) throw new HttpError(400, 'Please try again.');

  const esiId = validateEsiId(body.esiId);
  if (!esiId) throw new HttpError(400, 'Enter the ESI ID from your bill. It is 17 to 22 digits.');
  const meterNumber = validateMeterNumber(body.meterNumber);
  if (!meterNumber) throw new HttpError(400, 'Enter the meter number from your bill.');
  const email = cleanEmail(body.email);
  if (!email) throw new HttpError(400, 'Enter the email Smart Meter Texas should send the approval to.');
  if (body.consent !== true) throw new HttpError(400, 'Check the box to agree to share your usage.');

  const token = randomBytes(24).toString('base64url');
  const now = new Date().toISOString();
  let row: ShareRow | null;
  try {
    row = await insertReturning<ShareRow>('smt_authorizations', {
      id: randomUUID(),
      source: 'homeowner',
      esi_id: esiId,
      meter_number: meterNumber,
      customer_email: email,
      consent_at: now,
      consent_text: SMT_HOMEOWNER_CONSENT_TEXT,
      status: 'pending_setup',
      status_token_hash: hashShareToken(token),
    });
  } catch (error) {
    if (notReady(error)) throw new HttpError(503, 'Usage sharing is not open yet. Please call or text 510-241-7007.');
    throw error;
  }
  if (!row) throw new HttpError(502, 'We could not save your request. Please try again.');

  const config = readSmtConfig();
  if (config) {
    try {
      const created = await requestNewAgreement(config, { esiId, meterNumber, email, consent: true });
      const patch = {
        status: created.status,
        smt_agreement_number: created.agreementNumber,
        smt_trans_id: created.transId,
        sync_note: created.error,
        last_error: created.error,
        last_checked_at: new Date().toISOString(),
      };
      await patchRows('smt_authorizations', { id: `eq.${row.id}` }, patch).catch(() => 0);
      row = { ...row, status: created.status, smt_agreement_number: created.agreementNumber, sync_note: created.error };
    } catch (error) {
      // SMT unreachable: leave it pending_setup so the refresh job sends it later.
      console.error('smt share request failed', error instanceof Error ? error.name : 'error');
    }
  }
  return respond(row, [], { token });
}

async function readShare(request: Request, url: URL): Promise<Response> {
  enforceRateLimit(`smt-share-read:${clientIp(request)}`, 60, TEN_MINUTES);
  const token = url.searchParams.get('token')?.trim() || '';
  if (!TOKEN_RE.test(token)) throw new HttpError(404, 'That link is not valid.');

  let row: ShareRow | null;
  try {
    row = await selectOne<ShareRow>('smt_authorizations', { status_token_hash: `eq.${hashShareToken(token)}` }, SELECT);
  } catch (error) {
    if (notReady(error)) throw new HttpError(404, 'That link is not valid.');
    throw error;
  }
  if (!row) throw new HttpError(404, 'That link is not valid.');

  let monthly = await loadMonthly(row.id).catch(() => []);
  const config = readSmtConfig();
  const now = Date.now();
  let usageDelayed = false;

  if (config && stale(row.last_checked_at, now)) {
    const checkedAt = new Date(now).toISOString();
    const patch: Record<string, unknown> = { last_checked_at: checkedAt };
    try {
      if (row.status === 'pending_setup' && row.meter_number && row.customer_email) {
        // Saved before SMT credentials existed, or SMT was down. Send it now.
        const created = await requestNewAgreement(config, {
          esiId: row.esi_id,
          meterNumber: row.meter_number,
          email: row.customer_email,
          consent: true,
        });
        Object.assign(patch, {
          smt_agreement_number: created.agreementNumber,
          smt_trans_id: created.transId,
          sync_note: created.error,
          last_error: created.error,
        });
        row = { ...row, status: created.status, smt_agreement_number: created.agreementNumber };
      } else if (row.status === 'requested' && row.smt_agreement_number) {
        const checked = await requestAgreementStatus(config, row.smt_agreement_number);
        if (!checked.error) row = { ...row, status: checked.status };
      }
      if (row.status === 'approved' && monthly.length === 0) {
        const end = new Date(now);
        const start = new Date(now - 365 * DAY_MS);
        const usage = await requestMonthlyUsage(config, row.esi_id, start, end);
        if (usage.asyncDelivery) usageDelayed = true;
        else if (!usage.error && usage.rows.length > 0) {
          await saveMonthly(row, usage.rows);
          monthly = summarizeMonthly(usage.rows).rows;
        }
      }
    } catch (error) {
      console.error('smt share check failed', error instanceof Error ? error.name : 'error');
    }
    patch.status = row.status;
    await patchRows('smt_authorizations', { id: `eq.${row.id}` }, patch).catch(() => 0);
  }

  return respond(row, monthly, { usageDelayed });
}
