import type { UsageMonth } from '../../shared/types';
import type { SmtStatus } from '../lib/smt';
import type { MonthlyRow, UsageSummary } from '../lib/usage';
import { supabase } from '../lib/supabase';

export type SmtLookupResult = {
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

export class SmtLookupError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function callSmt<T>(init: {
  method?: 'GET' | 'POST';
  query?: Record<string, string>;
  body?: unknown;
}): Promise<T> {
  if (!supabase) throw new SmtLookupError('The hub is not connected.', 503);
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new SmtLookupError('Sign in again to look up Smart Meter Texas usage.', 401);
  const params = new URLSearchParams({ route: 'smt', ...(init.query || {}) });
  const response = await fetch(`/api/assistant?${params.toString()}`, {
    method: init.method || 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !payload) {
    throw new SmtLookupError(payload?.error || 'Smart Meter Texas lookup did not answer. Please try again.', response.status);
  }
  return payload;
}

export const smtApi = {
  get: (params: { customerId?: string; esiId?: string }) => {
    const query: Record<string, string> = {};
    if (params.customerId) query.customerId = params.customerId;
    if (params.esiId) query.esiId = params.esiId;
    return callSmt<SmtLookupResult>({ method: 'GET', query });
  },
  lookup: (body: {
    esiId: string;
    customerId?: string;
    meterNumber?: string;
    email?: string;
    consent?: boolean;
  }) => callSmt<SmtLookupResult>({ method: 'POST', body }),
};
