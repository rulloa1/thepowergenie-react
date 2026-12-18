import { forwardRef, useState, type FormEvent } from 'react';
import { BadgeCheck, Check, Copy, Download, ExternalLink, Link2, QrCode, RotateCcw, Share2, Sparkles } from 'lucide-react';
import {
  PARTNER_KIND_LABELS,
  PARTNER_KINDS,
  partnerLink,
  partnerSlug,
  normalizePromoCode,
  PRODUCTION_SITE,
  type PartnerPublic,
} from '../../shared/partner';
import { PARTNER_PORTAL_PATH } from '../../shared/partnerPortal';
import LegalFooter from './LegalFooter';

type PartnerResult = PartnerPublic & { link: string; qrUrl: string; existing: boolean; dashboardUrl?: string };

const PRESENTS = 'presents the PowerGenie Experience';
const field = 'w-full min-h-12 rounded-xl border border-[#1A1A2E]/12 bg-[#F8FAFC] px-4 py-3 text-[1rem] text-[#1A1A2E] placeholder:text-[#94A0B4] transition focus:bg-white focus:outline-none focus:border-[#C24E00] focus:ring-4 focus:ring-[#FF6B00]/15';
const label = 'block mb-1.5 text-[0.86rem] font-semibold text-[#1A1A2E]';
const optional = <span className="font-normal text-[#6B7280]">(optional)</span>;
const gradientText = 'text-[#FF8A2B] supports-[background-clip:text]:text-transparent bg-clip-text bg-[linear-gradient(100deg,#FFB066_0%,#FF6B00_55%,#FF8A2B_100%)]';
const quietButton = 'inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-full border border-[#1A1A2E]/12 bg-white text-[#1A1A2E] font-semibold text-[0.9rem] transition hover:border-[#C24E00]/40 hover:bg-[#FFF8F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2';

function detailLine(businessName: string | null | undefined, promoCode: string | null | undefined): string {
  return [businessName?.trim(), promoCode ? `Promo code ${promoCode}` : ''].filter(Boolean).join(' · ');
}

/** Shows a short "Copied" after a successful copy. */
function useCopied() {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(key: string, value: string, promptLabel: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(current => (current === key ? null : current)), 2000);
    } catch {
      window.prompt(promptLabel, value);
    }
  }
  return { copied, copy };
}

/** What the partner's page will open with, drawn live as they type. */
function BannerPreview({ name, detail, link }: { name: string; detail: string; link: string }) {
  const shown = name || 'Your name';
  return (
    <div className="relative overflow-hidden rounded-[20px] border border-white/10 bg-[#0B1620] shadow-[0_24px_60px_rgba(0,0,0,0.35)]" aria-label="Preview of your page">
      <div className="flex items-center justify-center gap-2 px-4 py-2 text-[0.72rem] font-semibold text-white/80 bg-[#060E15] border-b border-[#FF8A2B]/25">
        <span aria-hidden="true" className="text-[#FFB066]">✦</span>
        <p className="m-0 truncate"><span className={`font-bold ${gradientText}`}>{shown}</span> {PRESENTS}</p>
      </div>
      <div className="relative px-6 pt-7 pb-6 bg-[radial-gradient(120%_90%_at_100%_0%,rgba(255,107,0,0.22),transparent_60%),linear-gradient(180deg,#0F2231,#0B1620)]">
        <p className="m-0 mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#FF8A2B]/30 px-2.5 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.18em] text-[#FFB066]">
          <span aria-hidden="true">✦</span> A personal invitation
        </p>
        <p className={`m-0 font-extrabold leading-[1] tracking-[-0.02em] break-words ${gradientText} ${shown.length > 22 ? 'text-[1.7rem]' : 'text-[clamp(2rem,4vw,2.7rem)]'}`} data-testid="partner-preview-name">
          {shown}
        </p>
        <p className="m-0 mt-2 flex items-center gap-2.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-white/85">
          <span aria-hidden="true" className="h-px w-6 bg-[linear-gradient(90deg,#FF6B00,transparent)]" />
          {PRESENTS}
        </p>
        {detail && <p className="m-0 mt-2 text-[0.82rem] font-semibold text-[#A9C1D6]">{detail}</p>}
        <p className="m-0 mt-5 inline-flex max-w-full items-center gap-2 rounded-full bg-white/8 border border-white/10 px-3 py-1.5 font-mono text-[0.78rem] text-[#FFD1A8]">
          <Link2 className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
          <span className="truncate">{link}</span>
        </p>
      </div>
    </div>
  );
}

/**
 * The bottom of /partners: a partner enters what they go by, an optional business name and
 * promo code, email and phone, and gets their personal link and QR code on the spot.
 */
const PartnerSignup = forwardRef<HTMLElement>(function PartnerSignup(_props, ref) {
  const [displayName, setDisplayName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PartnerResult | null>(null);
  const [emailed, setEmailed] = useState(false);
  const { copied, copy } = useCopied();

  const promo = normalizePromoCode(promoCode);
  const previewSlug = partnerSlug(promo) || partnerSlug(displayName) || 'your-name';
  const shortLink = (link: string) => link.replace(/^https:\/\//, '');
  const preview = result
    ? { name: result.displayName, detail: detailLine(result.businessName, result.promoCode), link: shortLink(result.link) }
    : { name: displayName.trim(), detail: detailLine(businessName, promo), link: shortLink(partnerLink(PRODUCTION_SITE, previewSlug)) };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch('/api/partner', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          displayName: form.get('displayName'),
          kind: form.get('kind'),
          businessName: form.get('businessName'),
          promoCode: form.get('promoCode'),
          email: form.get('email'),
          phone: form.get('phone'),
          pg_leave_blank: form.get('pg_leave_blank'),
        }),
      });
      const data = await response.json().catch(() => null) as { partner?: PartnerResult; emailed?: boolean; error?: string } | null;
      if (!response.ok || !data?.partner) {
        setError(data?.error || 'We could not create your link. Please try again.');
        return;
      }
      setResult(data.partner);
      setEmailed(data.emailed === true);
      requestAnimationFrame(() => document.getElementById('partner-result')?.focus());
    } catch {
      setError('We could not reach the server. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function downloadQr() {
    if (!result) return;
    try {
      const blob = await fetch(result.qrUrl).then(response => {
        if (!response.ok) throw new Error('qr');
        return response.blob();
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `powergenie-${result.slug}-qr.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      window.open(result.qrUrl, '_blank', 'noopener');
    }
  }

  async function share() {
    if (!result) return;
    const text = `${result.displayName} ${PRESENTS}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: text, text, url: result.link });
        return;
      } catch {
        /* cancelled */
      }
    }
    void copy('link', result.link, 'Copy your link');
  }

  function startOver() {
    setResult(null);
    setEmailed(false);
    setDisplayName('');
    setBusinessName('');
    setPromoCode('');
    setEmail('');
    requestAnimationFrame(() => document.getElementById('partner-name')?.focus());
  }

  return (
    <section
      ref={ref}
      id="partner-signup"
      tabIndex={-1}
      aria-labelledby="partner-signup-title"
      className="quote-panel relative z-45 bg-[#F6F7FB] text-[#1A1A2E] p-[calc(clamp(84px,10vw,112px)+env(safe-area-inset-top))_clamp(12px,4vw,56px)_calc(40px+env(safe-area-inset-bottom))]"
    >
      <div className="relative mx-auto max-w-[1240px] overflow-hidden rounded-[32px] bg-[#071B27] text-white shadow-[0_40px_100px_rgba(7,27,39,0.35)]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_60%_at_100%_0%,rgba(255,107,0,0.28),transparent_65%),radial-gradient(50%_50%_at_0%_100%,rgba(56,189,248,0.12),transparent_70%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.07] bg-[linear-gradient(rgba(255,255,255,0.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.6)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(80%_70%_at_30%_20%,#000,transparent)]" />

        <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(360px,500px)] gap-[clamp(28px,4vw,56px)] p-[clamp(22px,4.5vw,64px)] items-start">
          <div className="min-w-0">
            <p className="m-0 mb-4 inline-flex items-center gap-2 rounded-full border border-[#FF8A2B]/35 bg-[#FF6B00]/10 px-3 py-1 text-[0.72rem] font-bold uppercase tracking-[0.16em] text-[#FFB066]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              PowerGenie partners
            </p>
            <h2 id="partner-signup-title" className="m-0 font-extrabold tracking-[-0.025em] leading-[1.02] text-[clamp(2.2rem,4.6vw,3.6rem)]">
              Put your name on the{' '}
              <span className={gradientText}>PowerGenie Experience.</span>
            </h2>
            <p className="m-0 mt-5 max-w-[54ch] text-[1.05rem] leading-relaxed text-[#C9D8E6]">
              For spokespeople, models, creators and businesses. Tell us what you go by and you get your own
              page that opens with your name, plus a QR code for it. Every consult booked from your page is credited to you.
            </p>

            <div className="mt-8">
              <BannerPreview name={preview.name} detail={preview.detail} link={preview.link} />
              <p className="m-0 mt-3 text-[0.8rem] text-[#8FAEC7]">
                {result ? 'This is the top of your page.' : 'This is how the top of your page will look. It updates as you type.'}
              </p>
            </div>

            <ul className="m-0 mt-8 p-0 list-none grid gap-3 sm:grid-cols-3">
              {[
                { icon: Link2, title: 'Your own page', body: 'The full PowerGenie site, with your name at the top.' },
                { icon: QrCode, title: 'Your QR code', body: 'For flyers, stories, cards and your storefront.' },
                { icon: BadgeCheck, title: 'Your credit', body: 'Every consult booked from your page is tagged to you.' },
              ].map(({ icon: Icon, title, body }) => (
                <li key={title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <Icon className="h-5 w-5 text-[#FF8A2B]" aria-hidden="true" />
                  <p className="m-0 mt-2.5 font-bold text-[0.95rem]">{title}</p>
                  <p className="m-0 mt-1 text-[0.84rem] leading-snug text-[#A9C1D6]">{body}</p>
                </li>
              ))}
            </ul>
          </div>

          <div id="partner-result" tabIndex={-1} aria-live="polite" className="min-w-0 focus:outline-none lg:sticky lg:top-28">
            {result ? (
              <div className="rounded-[24px] bg-white text-[#1A1A2E] p-[clamp(20px,3vw,32px)] shadow-[0_24px_60px_rgba(0,0,0,0.3)]">
                <p className="m-0 inline-flex items-center gap-1.5 rounded-full bg-[#E8F7EF] border border-[#10B981]/30 px-3 py-1 text-[0.72rem] font-bold uppercase tracking-[0.14em] text-[#0B7A55]">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {result.existing ? 'Welcome back, here is your page' : 'Your page is ready'}
                </p>
                <p className={`m-0 mt-4 font-extrabold leading-[1.02] tracking-[-0.02em] break-words text-[#C24E00] supports-[background-clip:text]:text-transparent bg-clip-text bg-[linear-gradient(100deg,#FF6B00,#C24E00)] ${result.displayName.length > 22 ? 'text-[1.6rem]' : 'text-[clamp(1.9rem,3.4vw,2.4rem)]'}`}>
                  {result.displayName}
                </p>
                <p className="m-0 mt-1 text-[0.78rem] font-semibold uppercase tracking-[0.16em] text-[#4A5568]">{PRESENTS}</p>

                <figure className="m-0 mt-6 rounded-[20px] bg-[linear-gradient(160deg,#0B1620,#123047)] p-4 text-center">
                  <div className="mx-auto w-full max-w-[240px] rounded-2xl bg-white p-3 shadow-[0_12px_30px_rgba(0,0,0,0.35)]">
                    <img src={result.qrUrl} alt={`QR code that opens ${result.link}`} width={600} height={600} className="block w-full h-auto" />
                  </div>
                  <figcaption className="mt-3 text-[0.82rem] font-semibold text-white/85">Scan to open {result.displayName}&rsquo;s page</figcaption>
                </figure>

                <p className="m-0 mt-6 mb-1.5 text-[0.82rem] font-semibold text-[#4A5568]">Your link</p>
                <div className="flex items-stretch gap-2">
                  <a href={result.link} target="_blank" rel="noopener" className="flex min-w-0 flex-1 items-center rounded-xl border border-[#1A1A2E]/12 bg-[#F8FAFC] px-3.5 font-mono text-[0.86rem] text-[#0066CC] no-underline hover:underline" data-testid="partner-link">
                    <span className="truncate">{shortLink(result.link)}</span>
                  </a>
                  <button type="button" onClick={() => copy('link', result.link, 'Copy your link')} className={quietButton}>
                    {copied === 'link' ? <Check className="h-4 w-4 text-[#0B7A55]" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                    {copied === 'link' ? 'Copied' : 'Copy'}
                  </button>
                </div>

                {result.promoCode && (
                  <>
                    <p className="m-0 mt-4 mb-1.5 text-[0.82rem] font-semibold text-[#4A5568]">Your promo code</p>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex min-h-11 items-center rounded-xl border border-[#FF6B00]/30 bg-[#FFF4EA] px-4 font-mono text-[1rem] font-bold tracking-[0.06em] text-[#A84300]">{result.promoCode}</span>
                      <button type="button" onClick={() => copy('promo', result.promoCode || '', 'Copy your promo code')} className={quietButton}>
                        {copied === 'promo' ? <Check className="h-4 w-4 text-[#0B7A55]" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                        {copied === 'promo' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </>
                )}

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button type="button" onClick={downloadQr} className={quietButton}>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Save the QR code
                  </button>
                  <button type="button" onClick={share} className={quietButton}>
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                    Share my link
                  </button>
                  <a href={result.link} target="_blank" rel="noopener" className="sm:col-span-2 inline-flex items-center justify-center gap-2 min-h-12 rounded-full bg-[linear-gradient(100deg,#FF6B00,#C24E00)] text-white no-underline font-bold shadow-[0_10px_24px_rgba(194,78,0,0.35)] transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    Open my page
                  </a>
                </div>

                {/* Only claim a delivery the server confirmed. Texts are never sent from here. */}
                <p className="m-0 mt-5 rounded-xl bg-[#F6F7FB] px-4 py-3 text-[0.84rem] leading-relaxed text-[#4A5568]" data-testid="partner-delivery">
                  {emailed
                    ? <>We also emailed your link and QR code to <strong className="text-[#1A1A2E] break-all">{email}</strong>.</>
                    : <>Save your QR code and link now. If you lose them, enter the same email here and you will get this same link back.</>}
                </p>
                {result.dashboardUrl && (
                  <div className="mt-5 rounded-xl border border-[#FFB77C] bg-[#FFF8F2] px-4 py-3" data-testid="partner-dashboard-key">
                    <p className="m-0 text-[0.86rem] font-bold text-[#6D3900]">Your private dashboard link</p>
                    <p className="m-0 mt-0.5 text-[0.8rem] leading-relaxed text-[#6D3900]/85">It signs you in to your stats. Save it somewhere safe and don't share it.</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => copy('dashboard', result.dashboardUrl || '', 'Copy your private dashboard link')} className={quietButton}>
                        {copied === 'dashboard' ? <Check className="h-4 w-4 text-[#0B7A55]" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                        {copied === 'dashboard' ? 'Copied' : 'Copy private link'}
                      </button>
                    </div>
                  </div>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
                <a href={result.dashboardUrl || PARTNER_PORTAL_PATH} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#1A1A2E] px-5 font-semibold text-[0.9rem] text-white transition hover:bg-[#0B192C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2" data-testid="partner-portal-link">
                  Open your partner dashboard
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
                <button type="button" onClick={startOver} className="inline-flex items-center gap-1.5 border-0 bg-transparent p-0 text-[0.86rem] font-semibold text-[#0066CC] underline-offset-4 hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] rounded">
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign up someone else
                </button>
                </div>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="relative rounded-[24px] bg-white text-[#1A1A2E] p-[clamp(20px,3vw,32px)] shadow-[0_24px_60px_rgba(0,0,0,0.3)] grid gap-5">
                <div>
                  <p className="m-0 text-[1.25rem] font-extrabold tracking-tight">Get your link and QR code</p>
                  <p className="m-0 mt-1 text-[0.88rem] text-[#4A5568]">It takes about a minute, and your page is ready the moment you finish.</p>
                </div>
                <div>
                  <label htmlFor="partner-name" className={label}>Name or handle</label>
                  <input id="partner-name" name="displayName" required maxLength={80} autoComplete="name"
                    placeholder="Jaylen Carter or @jaylenc" className={field}
                    value={displayName} onChange={event => setDisplayName(event.target.value)} />
                  <p className="m-0 mt-1.5 text-[0.78rem] text-[#6B7280]">This is the name at the top of your page.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="partner-kind" className={label}>I am a</label>
                    <select id="partner-kind" name="kind" defaultValue="spokesperson" className={field}>
                      {PARTNER_KINDS.map(kind => <option key={kind} value={kind}>{PARTNER_KIND_LABELS[kind]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="partner-business" className={label}>Business name {optional}</label>
                    <input id="partner-business" name="businessName" maxLength={80} autoComplete="organization"
                      placeholder="Sol Café" className={field}
                      value={businessName} onChange={event => setBusinessName(event.target.value)} />
                  </div>
                </div>
                <div>
                  <label htmlFor="partner-promo" className={label}>Promo code {optional}</label>
                  <input id="partner-promo" name="promoCode" maxLength={24} autoCapitalize="characters" autoComplete="off"
                    placeholder="JAYLEN25" className={`${field} uppercase font-mono tracking-[0.04em]`}
                    value={promoCode} onChange={event => setPromoCode(event.target.value)} />
                  <p className="m-0 mt-1.5 text-[0.78rem] text-[#6B7280]">
                    Your link will be <span className="font-mono text-[#1A1A2E] break-all">/p/{previewSlug}</span>. A promo code becomes your link when you add one.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="partner-email" className={label}>Email</label>
                    <input id="partner-email" name="email" type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" className={field}
                      value={email} onChange={event => setEmail(event.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="partner-phone" className={label}>Phone</label>
                    <input id="partner-phone" name="phone" type="tel" required maxLength={40} autoComplete="tel" placeholder="(713) 555-0100" className={field} />
                  </div>
                </div>
                <div aria-hidden="true" className="absolute -left-[9999px] w-px h-px overflow-hidden">
                  <label htmlFor="partner-hp">Leave this blank</label>
                  <input id="partner-hp" name="pg_leave_blank" tabIndex={-1} autoComplete="off" />
                </div>
                {error && <p role="alert" className="m-0 rounded-xl bg-[#FDECEC] px-4 py-3 text-[0.92rem] font-semibold text-[#9B1C1C]">{error}</p>}
                <button type="submit" disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 min-h-[54px] px-6 rounded-full bg-[linear-gradient(100deg,#FF6B00,#C24E00)] text-white text-[1.02rem] font-bold shadow-[0_12px_28px_rgba(194,78,0,0.35)] transition hover:-translate-y-0.5 disabled:opacity-60 disabled:cursor-wait disabled:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2">
                  <QrCode className="w-5 h-5" aria-hidden="true" />
                  {submitting ? 'Creating your page…' : 'Create my page and QR code'}
                </button>
                <p className="m-0 text-[0.76rem] leading-relaxed text-[#6B7280]">
                  We use your email and phone only to reach you about your partner page and referral credit.
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
      <LegalFooter homeChrome />
    </section>
  );
});

export default PartnerSignup;
