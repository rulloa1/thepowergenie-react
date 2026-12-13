import { forwardRef, useState, type FormEvent } from 'react';
import { Check, Copy, Download, ExternalLink, QrCode, Share2 } from 'lucide-react';
import { PARTNER_KIND_LABELS, PARTNER_KINDS, partnerLink, partnerSlug, normalizePromoCode, PRODUCTION_SITE } from '../../shared/partner';
import LegalFooter from './LegalFooter';

type PartnerResult = { slug: string; displayName: string; link: string; qrUrl: string; existing: boolean };

const field = 'w-full min-h-12 rounded-xl border border-[#1A1A2E]/15 bg-white px-4 py-3 text-[1rem] text-[#1A1A2E] placeholder:text-[#8A94A6] focus:outline-none focus:border-[#C24E00] focus:ring-2 focus:ring-[#FF6B00]/30';
const label = 'block mb-1.5 text-[0.88rem] font-semibold text-[#1A1A2E]';

/**
 * The bottom of /partners: a partner enters what they go by, an optional promo code,
 * email and phone, and gets their personal link and QR code on the spot.
 */
const PartnerSignup = forwardRef<HTMLElement>(function PartnerSignup(_props, ref) {
  const [displayName, setDisplayName] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PartnerResult | null>(null);
  const [emailed, setEmailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const previewSlug = partnerSlug(normalizePromoCode(promoCode)) || partnerSlug(displayName);
  const previewLink = previewSlug ? partnerLink(PRODUCTION_SITE, previewSlug).replace(/^https:\/\//, '') : '';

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

  async function copyLink() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy your link', result.link);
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
    const text = `${result.displayName} presents the PowerGenie Experience`;
    if (navigator.share) {
      try {
        await navigator.share({ title: text, text, url: result.link });
        return;
      } catch {
        /* cancelled */
      }
    }
    void copyLink();
  }

  return (
    <section
      ref={ref}
      id="partner-signup"
      tabIndex={-1}
      aria-labelledby="partner-signup-title"
      className="quote-panel relative z-45 bg-[#F6F7FB] text-[#1A1A2E] p-[calc(clamp(84px,10vw,112px)+env(safe-area-inset-top))_clamp(16px,5vw,64px)_calc(40px+env(safe-area-inset-bottom))]"
    >
      <div className="max-w-[1080px]">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6B00]/10 border border-[#FF6B00]/20 mb-3">
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF6B00] animate-pulse" aria-hidden="true" />
          <p className="m-0 text-[0.72rem] font-bold tracking-[0.14em] uppercase text-[#A84300]">PowerGenie partners</p>
        </div>
        <h2 id="partner-signup-title" className="m-0 mb-3 font-bold text-[clamp(1.85rem,3.8vw,2.8rem)] tracking-tight leading-[1.08]">
          Get your own PowerGenie link
        </h2>
        <p className="m-0 mb-8 max-w-[60ch] text-[1.02rem] leading-relaxed text-[#4A5568]">
          Enter what you go by and we will make you a personal page that opens with
          <strong className="text-[#1A1A2E]"> “your name presents the PowerGenie Experience”</strong>,
          plus a QR code for it. Every consult booked from your page is credited to you.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(300px,400px)] gap-[clamp(20px,3vw,40px)] items-start">
          <form onSubmit={onSubmit} className="rounded-[22px] bg-white border border-[#1A1A2E]/8 shadow-[0_16px_40px_rgba(10,20,40,0.08)] p-[clamp(20px,3vw,32px)] grid gap-5">
            <div>
              <label htmlFor="partner-name" className={label}>Name, handle or business</label>
              <input id="partner-name" name="displayName" required maxLength={80} autoComplete="organization"
                placeholder="Jaylen Carter, @jaylenc, or Sol Café" className={field}
                value={displayName} onChange={event => setDisplayName(event.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="partner-kind" className={label}>You are a</label>
                <select id="partner-kind" name="kind" defaultValue="spokesperson" className={field}>
                  {PARTNER_KINDS.map(kind => <option key={kind} value={kind}>{PARTNER_KIND_LABELS[kind]}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="partner-promo" className={label}>Promo code <span className="font-normal text-[#6B7280]">(optional)</span></label>
                <input id="partner-promo" name="promoCode" maxLength={24} autoCapitalize="characters" autoComplete="off"
                  placeholder="JAYLEN25" className={`${field} uppercase`}
                  value={promoCode} onChange={event => setPromoCode(event.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="partner-email" className={label}>Email</label>
                <input id="partner-email" name="email" type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" className={field} />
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
            {previewLink && (
              <p className="m-0 text-[0.88rem] text-[#4A5568]">
                Your link will look like <span className="font-mono text-[#1A1A2E] break-all">{previewLink}</span>
              </p>
            )}
            {error && <p role="alert" className="m-0 rounded-xl bg-[#FDECEC] px-4 py-3 text-[0.92rem] font-semibold text-[#9B1C1C]">{error}</p>}
            <button type="submit" disabled={submitting}
              className="inline-flex items-center justify-center gap-2 min-h-[52px] px-6 rounded-full bg-[#C24E00] text-white font-bold shadow-[0_8px_20px_rgba(255,107,0,0.28)] hover:bg-[#B34700] disabled:opacity-60 disabled:cursor-wait transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2">
              <QrCode className="w-5 h-5" aria-hidden="true" />
              {submitting ? 'Creating your link…' : 'Create my link and QR code'}
            </button>
            <p className="m-0 text-[0.78rem] leading-relaxed text-[#6B7280]">
              We use your email and phone only to reach you about your partner link and referral credit.
            </p>
          </form>

          <aside
            id="partner-result"
            tabIndex={-1}
            aria-live="polite"
            className="rounded-[22px] bg-[#0B2233] text-[#F7FBFF] p-[clamp(20px,3vw,28px)] shadow-[0_16px_40px_rgba(10,20,40,0.22)] border border-white/10 focus:outline-none"
          >
            {result ? (
              <div className="grid gap-4">
                <div>
                  <p className="m-0 text-[0.72rem] font-bold tracking-[0.14em] uppercase text-[#FFD1A8]">
                    {result.existing ? 'Welcome back' : 'You are all set'}
                  </p>
                  <p className="m-0 mt-1 text-[1.3rem] font-bold leading-tight">{result.displayName}</p>
                  <p className="m-0 text-[0.85rem] text-[#A9C1D6]">presents the PowerGenie Experience</p>
                </div>
                <div className="rounded-2xl bg-white p-3 mx-auto w-full max-w-[260px]">
                  <img src={result.qrUrl} alt={`QR code for ${result.link}`} width={600} height={600} className="block w-full h-auto" />
                </div>
                <p className="m-0 font-mono text-[0.9rem] break-all text-[#FFD1A8]" data-testid="partner-link">{result.link}</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={copyLink} className="inline-flex items-center justify-center gap-2 min-h-11 rounded-full bg-white/10 hover:bg-white/20 font-semibold text-[0.9rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A2B]">
                    {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
                    {copied ? 'Copied' : 'Copy link'}
                  </button>
                  <button type="button" onClick={downloadQr} className="inline-flex items-center justify-center gap-2 min-h-11 rounded-full bg-white/10 hover:bg-white/20 font-semibold text-[0.9rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A2B]">
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Save QR
                  </button>
                  <button type="button" onClick={share} className="inline-flex items-center justify-center gap-2 min-h-11 rounded-full bg-white/10 hover:bg-white/20 font-semibold text-[0.9rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A2B]">
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                    Share
                  </button>
                  <a href={result.link} target="_blank" rel="noopener" className="inline-flex items-center justify-center gap-2 min-h-11 rounded-full bg-[#C24E00] hover:bg-[#B34700] text-white no-underline font-semibold text-[0.9rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A2B]">
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    Open my page
                  </a>
                </div>
                {emailed && <p className="m-0 text-[0.82rem] text-[#A9C1D6]">We also emailed your link and QR code to you.</p>}
              </div>
            ) : (
              <div className="grid gap-3">
                <p className="m-0 text-[0.72rem] font-bold tracking-[0.14em] uppercase text-[#FFD1A8]">What you get</p>
                <ul className="m-0 p-0 list-none grid gap-3 text-[0.95rem] leading-snug text-[#D9E6F2]">
                  <li>Your own page that opens with your name at the top.</li>
                  <li>A QR code for flyers, stories and your storefront.</li>
                  <li>Credit for every consult booked from your link.</li>
                </ul>
              </div>
            )}
          </aside>
        </div>
      </div>
      <LegalFooter homeChrome />
    </section>
  );
});

export default PartnerSignup;
