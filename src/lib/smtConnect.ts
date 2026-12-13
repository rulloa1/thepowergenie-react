import type { SmtStatus } from './smt.js';
import type { MonthlyRow } from './usage.js';

/**
 * Shared by /usage and server/smt/connect.ts.
 * The page never sees the ESI ID or email back from the server, only the
 * last four digits of the ESI ID so the homeowner knows which meter it is.
 */

export const SMT_CONNECT_ROUTE = '/api/assistant?route=smt-connect';
export const SMT_CONNECT_STATUS_ROUTE = '/api/assistant?route=smt-connect-status';

/** Where the page keeps its status token between visits. Never the ESI ID or email. */
export const SMT_CONNECT_STORAGE_KEY = 'pg.smtConnect.v1';

/** A homeowner can check a request for this long after sending it. */
export const SMT_CONNECT_TOKEN_DAYS = 30;

export type SmtConnectResult = {
  status: SmtStatus;
  meterEnding: string | null;
  monthly: MonthlyRow[];
  message: string | null;
  smtConfigured: boolean;
  asyncDelivery: boolean;
  checkedAt: string | null;
};

export type SmtConnectStarted = SmtConnectResult & { token: string };

/** 32 random bytes as base64url is 43 characters. Accept only that shape. */
export function validStatusToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^[A-Za-z0-9_-]{43}$/.test(trimmed) ? trimmed : null;
}

export function meterEnding(esiId: string | null | undefined): string | null {
  const digits = (esiId ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/** What the page says for each status. Plain words, no SMT jargon. */
export function connectStatusCopy(status: SmtStatus, smtConfigured: boolean): { title: string; body: string } {
  if (status === 'requested') {
    return {
      title: 'Check your email to approve',
      body: 'Smart Meter Texas sent you an email with The Power Genie\'s name on it. Open it and approve sharing. Your usage shows here once you do. It can take a few minutes after you approve.',
    };
  }
  if (status === 'approved') {
    return {
      title: 'Your usage is connected',
      body: 'Smart Meter Texas approved sharing. Here are your last 12 months.',
    };
  }
  if (status === 'expired') {
    return {
      title: 'This approval has ended',
      body: 'The Smart Meter Texas agreement for this meter has expired or was ended. Send the form again to start a new one.',
    };
  }
  if (status === 'failed') {
    return {
      title: 'Smart Meter Texas did not accept the request',
      body: 'Check that the ESI ID and meter number match your electric bill, then try again.',
    };
  }
  return {
    title: 'We saved your meter',
    body: smtConfigured
      ? 'Smart Meter Texas will email you an approval link shortly. Approve it, then come back to this page.'
      : 'Power Genie saved your request. Automatic lookup is unavailable and no approval email has been sent. You can still check your usage at SmartMeterTexas.com.',
  };
}
