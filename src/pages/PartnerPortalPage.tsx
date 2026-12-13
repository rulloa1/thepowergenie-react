import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  CalendarCheck,
  CalendarClock,
  Check,
  Copy,
  Download,
  ExternalLink,
  Home,
  Link2,
  LogOut,
  Mail,
  MessageSquareText,
  QrCode,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { PARTNER_KIND_LABELS, type PartnerKind } from '../../shared/partner';
import { REFERRAL_STATUS_LABELS, type PartnerDashboard, type ReferralStatus } from '../../shared/partnerPortal';

const API = '/api/partner-portal';
const navy = 'bg-[#0B192C] text-white';
const card = 'rounded-[20px] border border-[#1A1A2E]/10 bg-white shadow-[0_1px_2px_rgba(11,25,44,0.04)]';
const field = 'w-full min-h-12 rounded-xl border border-[#1A1A2E]/14 bg-white pl-10 pr-4 py-3 text-[1rem] text-[#1A1A2E] placeholder:text-[#94A0B4] focus:outline-none focus:border-[#C24E00] focus:ring-4 focus:ring-[#FF6B00]/15';
const primary = 'inline-flex w-full min-h-12 items-center justify-center gap-2 rounded-full bg-[#B54A00] px-6 font-semibold text-white transition hover:bg-[#9A3F00] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2';
const quiet = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-[#1A1A2E]/12 bg-white px-4 text-[0.88rem] font-semibold text-[#1A1A2E] transition hover:border-[#C24E00]/40 hover:bg-[#FFF8F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00]';

type State =
  | { phase: 'loading' }
  | { phase: 'signed-out' }
  | { phase: 'ready'; data: PartnerDashboard }
  | { phase: 'error'; message: string };

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; message?: string; error?: string }> {
  const response = await fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
  return { ok: response.ok, ...data };
}

function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(cents / 100);
}

function day(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' }).format(new Date(iso));
}

function Brand() {
  return (
    <a href="/" className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 ${navy}`}>
      <Sparkles className="h-4 w-4 text-[#FFB77C]" aria-hidden="true" />
      <span className="whitespace-nowrap text-[0.72rem] font-bold uppercase tracking-[0.14em]">The Power Genie</span>
    </a>
  );
}

const STATUS_STYLE: Record<ReferralStatus, string> = {
  qualified: 'bg-[#DCFCE7] text-[#14532D]',
  upcoming: 'bg-[#FFEDE2] text-[#6D3900]',
  consulted: 'bg-[#E8F0FE] text-[#1E3A8A]',
  cancelled: 'bg-[#EFEEEB] text-[#4B5563]',
};

/* ------------------------------------------------------------------ sign in */

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [channel, setChannel] = useState<'email' | 'sms'>('email');
  const [identifier, setIdentifier] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!identifier.trim()) return setError('Enter the email, phone number or handle you used for your page.');
    setBusy(true);
    setError(null);
    const result = await post({ action: 'send', identifier, channel }).catch(() => null);
    setBusy(false);
    if (!result?.ok) return setError(result?.error || 'We could not send a code. Please try again.');
    setSent(result.message || 'A sign-in code is on its way.');
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) return setError('Enter the six-digit code we sent you.');
    setBusy(true);
    setError(null);
    const result = await post({ action: 'verify', identifier, code }).catch(() => null);
    setBusy(false);
    if (!result?.ok) return setError(result?.error || 'That code could not be checked. Please try again.');
    onSignedIn();
  }

  const tab = (value: 'email' | 'sms', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={channel === value}
      onClick={() => { setChannel(value); setSent(null); setCode(''); setError(null); }}
      className={`min-h-10 flex-1 rounded-full text-[0.86rem] font-semibold transition ${channel === value ? 'bg-white text-[#1A1A2E] shadow-sm' : 'text-[#4B5563] hover:text-[#1A1A2E]'}`}
    >
      {label}
    </button>
  );

  return (
    <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-10 px-6 py-12 lg:grid-cols-[1fr_minmax(0,440px)]">
      <section className="flex flex-col items-start gap-5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FFB77C] bg-[#FFEDE2] px-3 py-1 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-[#6D3900]">
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Partner portal
        </span>
        <h1 className="m-0 text-[clamp(2rem,4vw,2.75rem)] font-extrabold leading-[1.05] tracking-[-0.02em] text-[#1A1A2E]">
          Sign in to your partner dashboard.
        </h1>
        <p className="m-0 max-w-md text-[1.02rem] text-[#4B5563]">
          See how your <code className="rounded-md border border-[#1A1A2E]/12 bg-white px-1.5 py-0.5 font-mono text-[0.85em]">/p/your-handle</code> link
          is doing, follow the consults booked from it, and grab your QR code.
        </p>
        <div className={`w-full max-w-md rounded-[20px] p-5 ${navy}`}>
          <p className="m-0 mb-3 text-[0.7rem] font-bold uppercase tracking-[0.14em] text-[#FFB77C]">What's inside</p>
          <ul className="m-0 grid list-none gap-2.5 p-0 text-[0.92rem] text-white/90">
            <li className="flex items-center gap-2.5"><CalendarCheck className="h-4 w-4 text-[#FFB77C]" aria-hidden="true" /> Every consult booked from your page</li>
            <li className="flex items-center gap-2.5"><Home className="h-4 w-4 text-[#FFB77C]" aria-hidden="true" /> Qualified homes and the credit you have earned</li>
            <li className="flex items-center gap-2.5"><QrCode className="h-4 w-4 text-[#FFB77C]" aria-hidden="true" /> Your link, promo code and QR code in one place</li>
          </ul>
        </div>
      </section>

      <section className={`${card} p-6 sm:p-8`}>
        <h2 className="m-0 text-[1.5rem] font-bold text-[#1A1A2E]">Welcome back</h2>
        <p className="m-0 mt-1 text-[0.9rem] text-[#4B5563]">We send a one-time code to the email or phone you used to create your page.</p>

        <div role="tablist" aria-label="How to get your code" className="mt-5 flex gap-1 rounded-full bg-[#EFEEEB] p-1">
          {tab('email', 'Email me a code')}
          {tab('sms', 'Text me a code')}
        </div>

        {!sent ? (
          <form className="mt-5 grid gap-4" onSubmit={send} noValidate>
            <label className="grid gap-1.5">
              <span className="text-[0.86rem] font-semibold text-[#1A1A2E]">Email, phone or partner handle</span>
              <span className="relative">
                {channel === 'email'
                  ? <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" aria-hidden="true" />
                  : <MessageSquareText className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" aria-hidden="true" />}
                <input
                  className={field}
                  value={identifier}
                  onChange={event => setIdentifier(event.target.value)}
                  placeholder="you@email.com, phone or @handle"
                  autoComplete="username"
                  autoFocus
                />
              </span>
            </label>
            {error && <p role="alert" className="m-0 rounded-xl bg-[#FFDAD6] px-3.5 py-2.5 text-[0.88rem] text-[#93000A]">{error}</p>}
            <button type="submit" className={primary} disabled={busy}>
              {busy ? 'Sending…' : channel === 'email' ? 'Email me a sign-in code' : 'Text me a sign-in code'}
              {!busy && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
            </button>
          </form>
        ) : (
          <form className="mt-5 grid gap-4" onSubmit={verify} noValidate>
            <p role="status" className="m-0 rounded-xl bg-[#DCFCE7] px-3.5 py-2.5 text-[0.88rem] text-[#14532D]">{sent}</p>
            <label className="grid gap-1.5">
              <span className="text-[0.86rem] font-semibold text-[#1A1A2E]">Six-digit code</span>
              <input
                className={`${field} pl-4 text-center font-mono text-[1.3rem] tracking-[0.4em]`}
                value={code}
                onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
              />
            </label>
            {error && <p role="alert" className="m-0 rounded-xl bg-[#FFDAD6] px-3.5 py-2.5 text-[0.88rem] text-[#93000A]">{error}</p>}
            <button type="submit" className={primary} disabled={busy}>
              {busy ? 'Checking…' : 'Sign in to dashboard'}
              {!busy && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
            </button>
            <div className="flex flex-wrap justify-between gap-2 text-[0.86rem] font-semibold text-[#B54A00]">
              <button type="button" disabled={busy} onClick={() => void send()}>Send another code</button>
              <button type="button" disabled={busy} onClick={() => { setSent(null); setCode(''); setError(null); }}>Use a different email or phone</button>
            </div>
          </form>
        )}

        <p className="m-0 mt-6 text-center text-[0.86rem] text-[#4B5563]">
          New partner? <a href="/partners#partner-signup" className="font-semibold text-[#B54A00] hover:underline">Create your partner page</a>
        </p>
      </section>
    </main>
  );
}

/* --------------------------------------------------------------- dashboard */

function useCopied() {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(current => (current === key ? null : current)), 2000);
    } catch {
      window.prompt('Copy this', value);
    }
  }
  return { copied, copy };
}

async function downloadQr(qrUrl: string, slug: string) {
  try {
    const blob = await fetch(qrUrl).then(response => {
      if (!response.ok) throw new Error('qr');
      return response.blob();
    });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `powergenie-${slug}-qr.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  } catch {
    window.open(qrUrl, '_blank', 'noopener');
  }
}

function Stat({ icon: Icon, label, value, note }: { icon: typeof Home; label: string; value: string; note: string }) {
  return (
    <div className={`${card} p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-2 text-[0.66rem] sm:text-[0.7rem] font-bold uppercase tracking-[0.12em] text-[#4B5563]">
        {label}
        <Icon className="h-4 w-4 text-[#B54A00]" aria-hidden="true" />
      </div>
      <p className="m-0 mt-2 text-[1.6rem] sm:text-[1.9rem] font-extrabold tracking-tight text-[#1A1A2E]">{value}</p>
      <p className="m-0 mt-0.5 text-[0.8rem] text-[#6B7280]">{note}</p>
    </div>
  );
}

function Dashboard({ data, onSignOut }: { data: PartnerDashboard; onSignOut: () => void }) {
  const { partner, stats, referrals } = data;
  const { copied, copy } = useCopied();
  const shortLink = partner.link.replace(/^https?:\/\//, '');
  const role = PARTNER_KIND_LABELS[partner.kind as PartnerKind] ?? 'Partner';
  const firstName = partner.displayName.split(/\s+/)[0];

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-6 py-8">
      <section className={`flex flex-col gap-5 rounded-[24px] p-6 sm:p-8 md:flex-row md:items-center md:justify-between ${navy}`}>
        <div className="min-w-0">
          <p className="m-0 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[0.66rem] font-bold uppercase tracking-[0.12em] text-[#14532D]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" aria-hidden="true" /> Page live
            </span>
            <span className="truncate font-mono text-[0.82rem] text-[#FFB77C]">{shortLink}</span>
          </p>
          <h1 className="m-0 mt-3 text-[clamp(1.6rem,3vw,2.1rem)] font-extrabold tracking-[-0.01em]">Welcome back, {firstName}</h1>
          <p className="m-0 mt-1 text-[0.92rem] text-white/75">
            Here is how your partner page{partner.promoCode ? <> and promo code <strong className="font-mono text-white">{partner.promoCode}</strong></> : null} are doing.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => copy('link', partner.link)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#B54A00] px-5 font-semibold text-white hover:bg-[#9A3F00]">
            {copied === 'link' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copied === 'link' ? 'Copied' : 'Copy link'}
          </button>
          <button type="button" onClick={() => void downloadQr(partner.qrUrl, partner.slug)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 bg-white/5 px-5 font-semibold text-white hover:bg-white/10">
            <Download className="h-4 w-4" aria-hidden="true" /> Download QR
          </button>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-label="Your numbers">
        <Stat icon={CalendarCheck} label="Consults booked" value={String(stats.consults)} note="From your page, all time" />
        <Stat icon={CalendarClock} label="Coming up" value={String(stats.upcomingThisWeek)} note="Consults in the next 7 days" />
        <Stat icon={Home} label="Qualified homes" value={String(stats.qualifiedHomes)} note="Confirmed by the Power Genie team" />
        <Stat icon={Wallet} label="Credit earned" value={money(stats.creditsCents)} note="For qualified homes" />
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className={`${card} overflow-hidden`}>
          <div className="flex items-start justify-between gap-4 p-5">
            <div>
              <h2 className="m-0 text-[1.05rem] font-bold text-[#1A1A2E]">Homeowners from your page</h2>
              <p className="m-0 mt-0.5 text-[0.84rem] text-[#6B7280]">Consults booked through your link. Names are shortened to protect homeowners' privacy.</p>
            </div>
            <BarChart3 className="h-5 w-5 flex-none text-[#B54A00]" aria-hidden="true" />
          </div>
          {referrals.length === 0 ? (
            <div className="border-t border-[#1A1A2E]/8 px-5 py-10 text-center">
              <p className="m-0 font-semibold text-[#1A1A2E]">No consults booked yet</p>
              <p className="m-0 mt-1 text-[0.88rem] text-[#6B7280]">Share your link or QR code. Bookings show up here as soon as they are made.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[0.9rem]">
                <thead>
                  <tr className="border-y border-[#1A1A2E]/8 bg-[#F5F3F0] text-[0.7rem] font-bold uppercase tracking-[0.1em] text-[#4B5563]">
                    <th scope="col" className="px-5 py-2.5">Homeowner</th>
                    <th scope="col" className="px-5 py-2.5">Status</th>
                    <th scope="col" className="px-5 py-2.5 text-right">Consult date</th>
                  </tr>
                </thead>
                <tbody>
                  {referrals.map(row => (
                    <tr key={row.id} className="border-b border-[#1A1A2E]/6 last:border-0">
                      <td className="px-5 py-3 font-semibold text-[#1A1A2E]">{row.homeowner}</td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.76rem] font-semibold ${STATUS_STYLE[row.status]}`}>{REFERRAL_STATUS_LABELS[row.status]}</span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right text-[#4B5563]">{day(row.consultAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="flex flex-col gap-5">
          <section className={`${card} p-5`}>
            <h2 className="m-0 text-[1.05rem] font-bold text-[#1A1A2E]">Your page</h2>
            <dl className="m-0 mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[0.86rem]">
              <dt className="text-[#6B7280]">Link</dt>
              <dd className="m-0 truncate text-right font-mono text-[#B54A00]">/p/{partner.slug}</dd>
              <dt className="text-[#6B7280]">Promo code</dt>
              <dd className="m-0 text-right font-mono text-[#1A1A2E]">{partner.promoCode || '—'}</dd>
              <dt className="text-[#6B7280]">Role</dt>
              <dd className="m-0 text-right text-[#1A1A2E]">{role}</dd>
              {partner.businessName && <><dt className="text-[#6B7280]">Business</dt><dd className="m-0 truncate text-right text-[#1A1A2E]">{partner.businessName}</dd></>}
              <dt className="text-[#6B7280]">Email</dt>
              <dd className="m-0 truncate text-right text-[#1A1A2E]">{partner.email}</dd>
              <dt className="text-[#6B7280]">Phone</dt>
              <dd className="m-0 text-right text-[#1A1A2E]">{partner.phone}</dd>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {partner.promoCode && (
                <button type="button" className={quiet} onClick={() => copy('promo', partner.promoCode || '')}>
                  {copied === 'promo' ? <Check className="h-4 w-4 text-[#15803D]" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                  {copied === 'promo' ? 'Copied' : 'Copy code'}
                </button>
              )}
              <a className={quiet} href={partner.link} target="_blank" rel="noopener">
                <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open page
              </a>
            </div>
          </section>

          <section className={`${card} flex flex-col items-center p-5 text-center`}>
            <img src={partner.qrUrl} alt={`QR code that opens ${partner.link}`} width={176} height={176} className="h-44 w-44 rounded-xl border border-[#1A1A2E]/8" />
            <p className="m-0 mt-3 font-semibold text-[#1A1A2E]">Your QR code</p>
            <p className="m-0 text-[0.82rem] text-[#6B7280]">Scan to open /p/{partner.slug}</p>
          </section>
        </aside>
      </div>

      <div className="flex justify-end">
        <button type="button" className={quiet} onClick={onSignOut}>
          <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
        </button>
      </div>
    </main>
  );
}

/* -------------------------------------------------------------------- page */

export default function PartnerPortalPage() {
  const [state, setState] = useState<State>({ phase: 'loading' });

  const load = useCallback(async () => {
    try {
      const response = await fetch(API, { credentials: 'same-origin' });
      if (response.status === 401) return setState({ phase: 'signed-out' });
      const data = (await response.json().catch(() => null)) as (PartnerDashboard & { error?: string }) | null;
      if (!response.ok || !data?.partner) return setState({ phase: 'error', message: data?.error || 'We could not load your dashboard.' });
      setState({ phase: 'ready', data });
    } catch {
      setState({ phase: 'error', message: 'We could not reach the server. Check your connection and try again.' });
    }
  }, []);

  useEffect(() => {
    document.title = 'Partner portal | The Power Genie';
    void load();
  }, [load]);

  async function signOut() {
    await post({ action: 'signout' }).catch(() => null);
    setState({ phase: 'signed-out' });
  }

  const signedIn = state.phase === 'ready' ? state.data.partner : null;

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F5F1] text-[#1A1A2E]">
      <header className="border-b border-[#1A1A2E]/8 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <Brand />
          {signedIn ? (
            <div className="flex items-center gap-2">
              <a className={quiet.replace('inline-flex', 'hidden sm:inline-flex')} href={signedIn.link} target="_blank" rel="noopener">
                Open live page <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
              <span className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#1A1A2E]/12 bg-white pl-1 pr-3 text-[0.86rem] font-semibold">
                <span className={`grid h-8 w-8 place-items-center rounded-full text-[0.72rem] ${navy}`} aria-hidden="true">
                  {signedIn.displayName.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()}
                </span>
                <span className="hidden max-w-[10rem] truncate sm:inline">{signedIn.displayName}</span>
              </span>
            </div>
          ) : (
            <a className={quiet} href="/partners#partner-signup">
              <Link2 className="h-4 w-4" aria-hidden="true" /> Create a partner page
            </a>
          )}
        </div>
      </header>

      {state.phase === 'loading' && <div className="flex flex-1 items-center justify-center text-[#6B7280]" role="status">Loading…</div>}
      {state.phase === 'signed-out' && <SignIn onSignedIn={() => { setState({ phase: 'loading' }); void load(); }} />}
      {state.phase === 'error' && (
        <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <p role="alert" className="m-0 text-[#93000A]">{state.message}</p>
          <button type="button" className={quiet} onClick={() => { setState({ phase: 'loading' }); void load(); }}>Try again</button>
        </div>
      )}
      {state.phase === 'ready' && <Dashboard data={state.data} onSignOut={() => void signOut()} />}
    </div>
  );
}
