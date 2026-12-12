import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Mail, Phone, RefreshCw } from 'lucide-react';
import { SMT_HOMEOWNER_CONSENT_TEXT } from '../../shared/types';
import { BrandMark, Notice, Spinner, inputClass, labelClass } from '../hub/ui';
import { LanguageSwitcher, fill, useLang } from '../i18n';
import { monthLabel, type MonthlyRow } from '../lib/usage';

/**
 * /usage — a homeowner shares Smart Meter Texas usage without booking a call.
 * The server returns a private token. It lives in the URL (?t=) and in
 * localStorage so the homeowner can come back after approving in the SMT email.
 */

type ShareStatus = 'waiting' | 'check_email' | 'approved' | 'expired' | 'failed';

type ShareResult = {
  token?: string;
  status: ShareStatus;
  esiLast4: string;
  monthly: MonthlyRow[];
  averageKwh: number | null;
  totalKwh: number | null;
  usageDelayed: boolean;
};

const STORAGE_KEY = 'pg-smt-share';
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const ENDPOINT = '/api/assistant?route=smt-share';

function readToken(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get('t');
  if (fromUrl && TOKEN_RE.test(fromUrl)) return fromUrl;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && TOKEN_RE.test(saved)) return saved;
  } catch {
    /* storage blocked */
  }
  return null;
}

function keepToken(token: string | null) {
  const url = new URL(window.location.href);
  if (token) url.searchParams.set('t', token);
  else url.searchParams.delete('t');
  window.history.replaceState(null, '', url.pathname + url.search);
  try {
    if (token) window.localStorage.setItem(STORAGE_KEY, token);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage blocked */
  }
}

async function callShare(init: { method: 'GET'; token: string } | { method: 'POST'; body: unknown }): Promise<ShareResult> {
  const url = init.method === 'GET' ? `${ENDPOINT}&token=${encodeURIComponent(init.token)}` : ENDPOINT;
  const response = await fetch(url, {
    method: init.method,
    headers: init.method === 'POST' ? { 'content-type': 'application/json' } : undefined,
    body: init.method === 'POST' ? JSON.stringify(init.body) : undefined,
  });
  const payload = (await response.json().catch(() => null)) as (ShareResult & { error?: string }) | null;
  if (!response.ok || !payload) {
    const error = new Error(payload?.error || '');
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return payload;
}

const card = 'rounded-3xl border border-[#E2E8F0] bg-white p-7 shadow-[0_12px_40px_rgba(10,20,40,0.06)] sm:p-10';

export default function UsageSharePage() {
  const { t } = useLang();
  const u = t.usage;
  const [token, setToken] = useState<string | null>(readToken);
  const [result, setResult] = useState<ShareResult | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [checking, setChecking] = useState(false);
  const [stillWaiting, setStillWaiting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [esiId, setEsiId] = useState('');
  const [meterNumber, setMeterNumber] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const honeypot = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = u.docTitle;
  }, [u.docTitle]);

  const startOver = useCallback((message: string | null = null) => {
    keepToken(null);
    setToken(null);
    setResult(null);
    setStillWaiting(false);
    setNotice(message);
  }, []);

  const check = useCallback(async (current: string, manual: boolean) => {
    if (manual) setChecking(true);
    try {
      const next = await callShare({ method: 'GET', token: current });
      setResult(next);
      setStillWaiting(manual && next.status === 'check_email');
    } catch (reason) {
      const status = (reason as { status?: number }).status;
      if (status === 404) startOver(u.notFound);
      else if (manual) setStillWaiting(true);
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, [startOver, u.notFound]);

  useEffect(() => {
    if (token) void check(token, false);
    // Only on first load; later checks are the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    const id = esiId.replace(/[\s-]/g, '');
    if (!/^\d{17,22}$/.test(id)) return setError(u.errEsiid);
    if (!/^[A-Za-z0-9-]{1,30}$/.test(meterNumber.trim())) return setError(u.errMeter);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError(u.errEmail);
    if (!consent) return setError(u.errConsent);
    setBusy(true);
    try {
      const created = await callShare({
        method: 'POST',
        body: {
          esiId: id,
          meterNumber: meterNumber.trim(),
          email: email.trim(),
          consent: true,
          pg_leave_blank: honeypot.current?.value ?? '',
        },
      });
      if (created.token) {
        keepToken(created.token);
        setToken(created.token);
      }
      setResult(created);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : u.errGeneric);
    } finally {
      setBusy(false);
    }
  };

  const help = (
    <p className="mt-5 text-[0.92rem] leading-relaxed text-[#4A5568]">
      {u.help}{' '}
      <a className="font-bold text-[#0066CC] underline" href="tel:+15102417007">510-241-7007</a>.
    </p>
  );

  const checkButton = token ? (
    <button
      type="button"
      onClick={() => void check(token, true)}
      disabled={checking}
      className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-[#FF6B00] px-6 py-3 text-[0.98rem] font-bold text-white transition-colors hover:bg-[#E65F00] disabled:opacity-60"
    >
      {checking ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
      {checking ? u.checking : u.checkNow}
    </button>
  ) : null;

  const startOverButton = (
    <button
      type="button"
      onClick={() => startOver()}
      className="mt-6 inline-flex items-center justify-center rounded-full border border-[#E2E8F0] px-6 py-3 text-[0.98rem] font-bold text-[#1A1A2E] hover:border-[#FF6B00]"
    >
      {u.startOver}
    </button>
  );

  let body: React.ReactNode;
  if (loading) {
    body = (
      <div className="flex justify-center py-20">
        <Spinner className="h-6 w-6" />
      </div>
    );
  } else if (result && (result.status === 'check_email' || result.status === 'waiting')) {
    const waiting = result.status === 'waiting';
    body = (
      <section className={`${card} text-center`}>
        <span className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FFF5EC]">
          <Mail className="h-8 w-8 text-[#FF6B00]" strokeWidth={2.2} />
        </span>
        <h1 className="m-0 text-2xl font-extrabold tracking-tight">{waiting ? u.waitingTitle : u.checkTitle}</h1>
        <p className="mt-4 text-[0.98rem] leading-relaxed text-[#4A5568]">
          {waiting ? u.waitingBody : fill(u.checkBody, { last4: result.esiLast4 })}
        </p>
        {checkButton}
        {stillWaiting ? (
          <div className="mt-5 text-left"><Notice tone="info">{u.stillWaiting}</Notice></div>
        ) : null}
        <p className="mt-5 text-[0.85rem] text-[#64748B]">{u.keepLink}</p>
        {help}
      </section>
    );
  } else if (result && result.status === 'approved') {
    const rows = result.monthly;
    const peak = rows.reduce((max, row) => Math.max(max, row.kwh), 0);
    body = (
      <section className={card}>
        <span className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#DCFCE7]">
          <Check className="h-8 w-8 text-[#166534]" strokeWidth={2.5} />
        </span>
        <h1 className="m-0 text-2xl font-extrabold tracking-tight">{u.approvedTitle}</h1>
        {rows.length > 0 ? (
          <>
            <p className="mt-3 text-[0.98rem] leading-relaxed text-[#4A5568]">
              {fill(u.approvedBody, { months: String(rows.length), last4: result.esiLast4 })}
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#F8FAFC] px-4 py-3">
                <dt className="text-[0.8rem] font-semibold text-[#64748B]">{u.average}</dt>
                <dd className="m-0 mt-1 text-xl font-extrabold">{result.averageKwh != null ? `${Math.round(result.averageKwh).toLocaleString()} kWh` : '—'}</dd>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] px-4 py-3">
                <dt className="text-[0.8rem] font-semibold text-[#64748B]">{u.total}</dt>
                <dd className="m-0 mt-1 text-xl font-extrabold">{result.totalKwh != null ? `${result.totalKwh.toLocaleString()} kWh` : '—'}</dd>
              </div>
            </dl>
            <ul className="m-0 mt-6 grid list-none gap-2 p-0">
              {rows.map((row) => (
                <li key={`${row.periodStart}-${row.periodEnd}`} className="grid grid-cols-[5.5rem_1fr_5rem] items-center gap-3 text-[0.88rem]">
                  <span className="text-[#4A5568]">{monthLabel(row.periodStart)}</span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-[#F1F5F9]">
                    <span
                      className="block h-full rounded-full bg-[#FF6B00]"
                      style={{ width: `${peak > 0 ? Math.max(3, (row.kwh / peak) * 100) : 0}%` }}
                    />
                  </span>
                  <span className="text-right font-semibold tabular-nums">{Math.round(row.kwh).toLocaleString()} kWh</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="mt-3 text-[0.98rem] leading-relaxed text-[#4A5568]">
              {result.usageDelayed ? u.delayed : u.noUsage}
            </p>
            {checkButton}
          </>
        )}
        {help}
      </section>
    );
  } else if (result && (result.status === 'expired' || result.status === 'failed')) {
    const expired = result.status === 'expired';
    body = (
      <section className={`${card} text-center`}>
        <h1 className="m-0 text-2xl font-extrabold tracking-tight">{expired ? u.expiredTitle : u.failedTitle}</h1>
        <p className="mt-4 text-[0.98rem] leading-relaxed text-[#4A5568]">{expired ? u.expiredBody : u.failedBody}</p>
        {startOverButton}
        {help}
      </section>
    );
  } else {
    body = (
      <>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FFE0CC] bg-[#FFF5EC] px-3 py-1 text-[0.72rem] font-bold uppercase tracking-wider text-[#FF6B00]">
          {u.badge}
        </span>
        <h1 className="m-0 mt-3 text-[clamp(1.8rem,4vw,2.5rem)] font-extrabold leading-tight tracking-tight">{u.title}</h1>
        <p className="mt-3 text-[1rem] leading-relaxed text-[#4A5568]">{u.lead}</p>
        {notice ? <div className="mt-5"><Notice tone="warn">{notice}</Notice></div> : null}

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
            <label htmlFor="usage-esiid" className={labelClass}>{u.esiid}</label>
            <input
              id="usage-esiid"
              className={inputClass}
              inputMode="numeric"
              autoComplete="off"
              value={esiId}
              onChange={(event) => setEsiId(event.target.value)}
              placeholder={u.esiidPlaceholder}
              required
            />
          </div>

          <div>
            <label htmlFor="usage-meter" className={labelClass}>{u.meter}</label>
            <input
              id="usage-meter"
              className={inputClass}
              autoComplete="off"
              maxLength={30}
              value={meterNumber}
              onChange={(event) => setMeterNumber(event.target.value)}
              placeholder={u.meterPlaceholder}
              required
            />
          </div>

          <div>
            <label htmlFor="usage-email" className={labelClass}>{u.email}</label>
            <input
              id="usage-email"
              className={inputClass}
              type="email"
              autoComplete="email"
              maxLength={64}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            <p className="mt-1.5 text-[0.8rem] leading-relaxed text-[#64748B]">{u.emailHelp}</p>
          </div>

          <label className="flex items-start gap-3 text-[0.9rem] leading-relaxed" htmlFor="usage-consent">
            <input
              id="usage-consent"
              className="mt-1 h-4 w-4 shrink-0"
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            <span>{SMT_HOMEOWNER_CONSENT_TEXT}</span>
          </label>

          {error ? <Notice tone="error">{error}</Notice> : null}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#FF6B00] px-6 py-3.5 text-[1rem] font-bold text-white transition-colors hover:bg-[#E65F00] disabled:opacity-60"
          >
            {busy ? <Spinner className="h-4 w-4" /> : null}
            {busy ? u.sending : u.send}
          </button>
        </form>
        {help}
      </>
    );
  }

  return (
    <div className="book-page min-h-screen bg-gradient-to-b from-[#F8FAFC] via-[#F8FAFC] to-[#F1F5F9] text-[#1A1A2E]">
      <header className="border-b border-[#E2E8F0] bg-white/90">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <BrandMark />
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <a
              href="tel:+15102417007"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-1.5 text-[0.88rem] font-bold text-[#1A1A2E] no-underline transition-all hover:border-[#FF6B00] hover:bg-white"
            >
              <Phone className="h-4 w-4 text-[#FF6B00]" />
              <span className="hidden sm:inline">510-241-7007</span>
              <span className="sm:hidden">{u.call}</span>
            </a>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">{body}</main>
    </div>
  );
}
