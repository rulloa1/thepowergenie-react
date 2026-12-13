import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Gauge, Mail, Phone, RefreshCw } from 'lucide-react';
import { BrandMark, Button, Notice, Spinner, inputClass, labelClass } from '../hub/ui';
import { SMT_HOMEOWNER_CONSENT_TEXT } from '../../shared/types';
import { validateEsiId, validateMeterNumber } from '../lib/esiId';
import {
  SMT_CONNECT_ROUTE,
  SMT_CONNECT_STATUS_ROUTE,
  SMT_CONNECT_STORAGE_KEY,
  connectStatusCopy,
  validStatusToken,
  type SmtConnectResult,
  type SmtConnectStarted,
} from '../lib/smtConnect';
import { monthLabel, summarizeMonthly } from '../lib/usage';

/** While the homeowner waits on the SMT email, check again every 30 seconds, for 10 minutes. */
const POLL_MS = 30_000;
const POLL_LIMIT = 20;

async function postJson<T>(path: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) return { ok: false, status: response.status, error: payload.error || '' };
  return { ok: true, data: payload as T };
}

function readSavedToken(): string | null {
  try {
    return validStatusToken(window.localStorage.getItem(SMT_CONNECT_STORAGE_KEY));
  } catch {
    return null;
  }
}

function saveToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(SMT_CONNECT_STORAGE_KEY, token);
    else window.localStorage.removeItem(SMT_CONNECT_STORAGE_KEY);
  } catch {
    // Private browsing: the page still works for this visit.
  }
}

function UsageBars({ result }: { result: SmtConnectResult }) {
  const summary = summarizeMonthly(result.monthly);
  if (summary.rows.length === 0) return null;
  const max = Math.max(...summary.rows.map((row) => row.kwh), 1);
  return (
    <section className="mt-6 rounded-3xl border border-[#E2E8F0] bg-white p-5 shadow-[0_8px_30px_rgba(10,20,40,0.04)] sm:p-7">
      <h2 className="m-0 text-lg font-extrabold tracking-tight">Your last {summary.rows.length} months</h2>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-[#F8FAFC] p-4">
          <p className="m-0 text-[0.78rem] font-bold uppercase tracking-wider text-[#64748B]">Monthly average</p>
          <p className="m-0 mt-1 text-2xl font-extrabold">{summary.averageKwh?.toLocaleString('en-US')} kWh</p>
        </div>
        <div className="rounded-2xl bg-[#F8FAFC] p-4">
          <p className="m-0 text-[0.78rem] font-bold uppercase tracking-wider text-[#64748B]">Highest month</p>
          <p className="m-0 mt-1 text-2xl font-extrabold">
            {summary.peak ? `${summary.peak.kwh.toLocaleString('en-US')} kWh` : '—'}
          </p>
          {summary.peak ? <p className="m-0 text-[0.84rem] text-[#64748B]">{monthLabel(summary.peak.periodStart)}</p> : null}
        </div>
      </div>
      <ul className="m-0 mt-5 grid list-none gap-2 p-0" aria-label="Monthly electricity use">
        {summary.rows.map((row) => (
          <li key={`${row.periodStart}-${row.periodEnd}`} className="grid grid-cols-[5.5rem_1fr_5.5rem] items-center gap-3 text-[0.88rem]">
            <span className="text-[#4A5568]">{monthLabel(row.periodStart)}</span>
            <span className="h-3 overflow-hidden rounded-full bg-[#F1F5F9]">
              <span className="block h-full rounded-full bg-[#FF6B00]" style={{ width: `${Math.max(2, (row.kwh / max) * 100)}%` }} />
            </span>
            <span className="text-right font-bold tabular-nums">{row.kwh.toLocaleString('en-US')} kWh</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MeterUsagePanel({ embedded = false }: { embedded?: boolean }) {
  const Heading = embedded ? 'h2' : 'h1';
  const panel = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(SMT_CONNECT_ROUTE, { cache: 'no-store', signal: controller.signal })
      .then(async response => response.ok ? (await response.json()).configured === true : false)
      .then(setAvailable)
      .catch(() => { if (!controller.signal.aborted) setAvailable(false); });
    return () => controller.abort();
  }, []);
  const [esiId, setEsiId] = useState('');
  const [meterNumber, setMeterNumber] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [token, setToken] = useState<string | null>(() => readSavedToken());
  const [result, setResult] = useState<SmtConnectResult | null>(null);
  const honeypot = useRef<HTMLInputElement>(null);
  const polls = useRef(0);

  const startOver = useCallback(() => {
    saveToken(null);
    setToken(null);
    setResult(null);
    setError(null);
    polls.current = 0;
  }, []);

  const check = useCallback(async (current: string) => {
    setChecking(true);
    try {
      const answer = await postJson<SmtConnectResult>(SMT_CONNECT_STATUS_ROUTE, { token: current });
      if (answer.ok) {
        setResult(answer.data);
        setError(null);
      } else if (answer.status === 404 || answer.status === 400) {
        startOver();
        setError(answer.error || 'We could not find that request. Send the form again.');
      } else {
        setError(answer.error || 'We could not check that just now. Please try again.');
      }
    } catch {
      setError('We could not check that just now. Please try again.');
    } finally {
      setChecking(false);
    }
  }, [startOver]);

  // Coming back to the page picks up where the homeowner left off.
  useEffect(() => {
    if (token && !result) void check(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const waiting = !!token && !!result && (result.status === 'requested' || result.status === 'pending_setup' || (result.status === 'approved' && result.monthly.length === 0));
  useEffect(() => {
    if (!waiting || !token) return undefined;
    const timer = window.setTimeout(() => {
      if (polls.current >= POLL_LIMIT || document.hidden) return;
      polls.current += 1;
      void check(token);
    }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, token, result, check]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const esi = validateEsiId(esiId);
    if (!esi) return setError('Enter the ESI ID from your bill. It is 17 to 22 digits.');
    const meter = validateMeterNumber(meterNumber);
    if (!meter) return setError('Enter the meter number from your bill.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter the email Smart Meter Texas should use.');
    if (!consent) return setError('Check the box to share your usage.');
    setBusy(true);
    try {
      const answer = await postJson<SmtConnectStarted>(SMT_CONNECT_ROUTE, {
        esiId: esi,
        meterNumber: meter,
        email: email.trim(),
        consent: true,
        pg_leave_blank: honeypot.current?.value ?? '',
      });
      if (!answer.ok) {
        setError(answer.error || 'We could not send that just now. Please try again.');
        return;
      }
      const { token: newToken, ...rest } = answer.data;
      saveToken(newToken);
      setToken(newToken);
      setResult(rest);
      polls.current = 0;
      // The ESI ID and email are not kept on the page once they are sent.
      setEsiId('');
      setMeterNumber('');
      setEmail('');
      setConsent(false);
      panel.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch {
      setError('We could not send that just now. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const copy = result ? connectStatusCopy(result.status, result.smtConfigured) : null;
  const done = result?.status === 'approved' && result.monthly.length > 0;

  return (
    <div ref={panel} className="scroll-mt-24">
        {token && result && copy ? (
          <>
            <section className="rounded-3xl border border-[#E2E8F0] bg-white p-7 text-center shadow-[0_12px_40px_rgba(10,20,40,0.06)] sm:p-10">
              <span className={`mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl ${done ? 'bg-[#DCFCE7]' : 'bg-[#FFF5EC]'}`}>
                {done ? <Check className="h-8 w-8 text-[#166534]" strokeWidth={2.5} /> : <Mail className="h-8 w-8 text-[#FF6B00]" />}
              </span>
              <Heading className="m-0 text-2xl font-extrabold tracking-tight">{copy.title}</Heading>
              <p className="mt-4 text-[0.98rem] leading-relaxed text-[#4A5568]">{copy.body}</p>
              {result.meterEnding ? (
                <p className="mt-2 text-[0.88rem] text-[#64748B]">ESI ID ending in {result.meterEnding}</p>
              ) : null}
              {result.message ? (
                <div className="mt-4 text-left"><Notice tone="info">{result.message}</Notice></div>
              ) : null}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {!done && result.status !== 'failed' && result.status !== 'expired' ? (
                  <Button type="button" variant="primary" onClick={() => void check(token)} disabled={checking}>
                    {checking ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
                    Check again
                  </Button>
                ) : null}
                <Button type="button" variant="ghost" onClick={startOver}>
                  Use a different meter
                </Button>
              </div>
            </section>
            {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
            <UsageBars result={result} />
          </>
        ) : token && !result ? (
          error ? (
            <div className="grid gap-4">
              <Notice tone="error">{error}</Notice>
              <div className="flex flex-wrap gap-3">
                <Button type="button" variant="primary" onClick={() => void check(token)} disabled={checking}>
                  {checking ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
                  Try again
                </Button>
                <Button type="button" variant="ghost" onClick={startOver}>Use a different meter</Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-center py-16"><Spinner className="h-6 w-6" /></div>
          )
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FFE0CC] bg-[#FFF5EC] px-3 py-1 text-[0.72rem] font-bold uppercase tracking-wider text-[#FF6B00]">
              <Gauge className="h-3.5 w-3.5" /> Smart Meter Texas
            </span>
            <Heading className="m-0 mt-3 text-[clamp(1.8rem,4vw,2.5rem)] font-extrabold leading-tight tracking-tight">
              See your last 12 months of electricity use
            </Heading>
            <p className="mt-3 text-[1rem] leading-relaxed text-[#4A5568]">
              {available === null ? 'Checking Smart Meter Texas availability…' : available
                ? 'Enter the details from your bill, then approve the Smart Meter Texas email. Return to this browser to see your monthly kWh.'
                : <>Automatic lookup is currently unavailable. You can save a request with Power Genie for later. No approval email will be sent now. To see your usage today, sign in at <a className="font-bold underline" href="https://www.smartmetertexas.com/" target="_blank" rel="noopener noreferrer">Smart Meter Texas</a>.</>}
            </p>

            <form
              onSubmit={submit}
              noValidate
              className="mt-7 grid gap-5 rounded-3xl border border-[#E2E8F0] bg-white p-5 shadow-[0_8px_30px_rgba(10,20,40,0.04)] sm:p-7"
            >
              <div aria-hidden="true" className="sr-only">
                <label>
                  Leave this blank
                  <input ref={honeypot} name="pg_leave_blank" tabIndex={-1} autoComplete="off" defaultValue="" />
                </label>
              </div>

              <div>
                <label htmlFor="usage-esiid" className={labelClass}>ESI ID</label>
                <input
                  id="usage-esiid"
                  className={inputClass}
                  inputMode="numeric"
                  autoComplete="off"
                  value={esiId}
                  onChange={(event) => setEsiId(event.target.value)}
                  placeholder="1008901023814889200000"
                  required
                />
                <p className="mt-1.5 text-[0.8rem] leading-relaxed text-[#64748B]">
                  17 to 22 digits, usually near your service address on the bill.
                </p>
              </div>

              <div>
                <label htmlFor="usage-meter" className={labelClass}>Meter number</label>
                <input
                  id="usage-meter"
                  className={inputClass}
                  autoComplete="off"
                  value={meterNumber}
                  onChange={(event) => setMeterNumber(event.target.value)}
                  maxLength={30}
                  required
                />
              </div>

              <div>
                <label htmlFor="usage-email" className={labelClass}>Email</label>
                <input
                  id="usage-email"
                  type="email"
                  className={inputClass}
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  maxLength={64}
                  required
                />
                <p className="mt-1.5 text-[0.8rem] leading-relaxed text-[#64748B]">
                  Use the address where you want to receive the approval email.
                </p>
              </div>

              <label className="flex items-start gap-3 text-[0.88rem] leading-relaxed text-[#4A5568]">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 shrink-0 accent-[#FF6B00]"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                <span>{SMT_HOMEOWNER_CONSENT_TEXT}</span>
              </label>

              {error ? <Notice tone="error">{error}</Notice> : null}

              <Button type="submit" variant="accent" disabled={busy || available === null}>
                {busy ? <Spinner className="h-4 w-4" /> : null}
                {available ? 'Send to Smart Meter Texas' : 'Save meter request'}
              </Button>
            </form>
          </>
        )}
    </div>
  );
}

export default function MeterUsagePage() {
  return (
    <div className="book-page min-h-screen bg-gradient-to-b from-[#F8FAFC] via-[#F8FAFC] to-[#F1F5F9] text-[#1A1A2E]">
      <header className="border-b border-[#E2E8F0] bg-white/90">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <BrandMark />
          <a
            href="tel:+15102417007"
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-1.5 text-[0.88rem] font-bold text-[#1A1A2E] no-underline transition-all hover:border-[#FF6B00] hover:bg-white"
          >
            <Phone className="h-4 w-4 text-[#FF6B00]" />
            <span className="hidden sm:inline">510-241-7007</span>
            <span className="sm:hidden">Call</span>
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <MeterUsagePanel />
      </main>
    </div>
  );
}
