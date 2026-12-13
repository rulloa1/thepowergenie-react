import { useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, Download, Mail, MessageSquare, QrCode, Sparkles } from 'lucide-react';
import { BrandMark } from '../hub/ui';
import { type PartnerIdentity } from '../lib/partners';

type SignupResult = {
  partner: PartnerIdentity;
  link: string;
  qr: string;
  sent: { emailed: boolean; texted: boolean };
};

const fieldClass =
  'w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-3 text-[1rem] text-[#1A1A2E] outline-none transition placeholder:text-[#94A3B8] hover:border-[#94A3B8] focus:border-[#FF6B00] focus:ring-4 focus:ring-[#FF6B00]/15';

/** One sentence for however the email and text went. */
function sentNote(sent: { emailed: boolean; texted: boolean }): string {
  const channels = [sent.emailed && 'email', sent.texted && 'text'].filter(Boolean);
  return channels.length
    ? `We sent the link and the QR code by ${channels.join(' and ')}.`
    : 'We could not send the email or the text right now. Save the link and the QR code below.';
}
const labelClass = 'mb-1.5 block text-[0.86rem] font-bold text-[#1A1A2E]';

/**
 * The page you send to spokespeople, models, creators and businesses.
 * They enter a name or handle, a promo code, an email and a phone number.
 * The system saves them and sends their link and QR code by email and text.
 */
export default function PartnerSignupPage() {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SignupResult | null>(null);
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);

  useEffect(() => {
    document.title = 'Get your PowerGenie page — The Power Genie';
  }, []);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    setError(null);
    const data = new FormData(event.currentTarget);
    setSending(true);
    try {
      const response = await fetch('/api/partner-signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          displayName: data.get('displayName'),
          kind: data.get('kind'),
          businessName: data.get('businessName'),
          promoCode: data.get('promoCode'),
          email: data.get('email'),
          phone: data.get('phone'),
          pg_leave_blank: data.get('pg_leave_blank'),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof payload.error === 'string' ? payload.error : 'We could not make your page. Please try again.');
        return;
      }
      setResult(payload as SignupResult);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  const copy = async (value: string, what: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#FFF8F1_0%,#F6F7FB_46%,#F1F5F9_100%)] text-[#1A1A2E]">
      <header className="border-b border-[#1A1A2E]/8 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <a href="/" aria-label="The Power Genie home" className="no-underline">
            <BrandMark />
          </a>
          <a href="/" className="text-[0.86rem] font-bold text-[#0066CC] no-underline hover:underline">
            See the site
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B00]/25 bg-[#FFF5EC] px-3 py-1 text-[0.72rem] font-bold uppercase tracking-wider text-[#A84300]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Partner page
        </span>
        <h1 className="m-0 mt-3 text-[clamp(1.9rem,4.4vw,2.8rem)] font-extrabold leading-tight tracking-tight">
          Your name on the PowerGenie Experience.
        </h1>
        <p className="mt-3 max-w-[62ch] text-[1.02rem] leading-relaxed text-[#4A5568]">
          Add your name or handle, your promo code, and your email and phone. We make your own page at
          <code className="mx-1 rounded bg-white px-1.5 py-0.5 text-[0.9em] border border-[#E2E8F0]">/p/your-handle</code>
          and text you the link and a QR code. Share it with your followers or customers.
        </p>

        {result ? (
          <section aria-labelledby="ready-title" className="mt-8 rounded-3xl border border-[#E2E8F0] bg-white p-5 shadow-[0_12px_40px_rgba(10,20,40,0.06)] sm:p-8">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-[0.74rem] font-bold uppercase tracking-wider text-[#065F46]">
              <Check className="h-3.5 w-3.5" aria-hidden="true" /> Your page is live
            </span>
            <h2 id="ready-title" className="m-0 mt-3 text-2xl font-extrabold tracking-tight">
              {result.partner.displayName} presents the PowerGenie Experience
            </h2>
            <p className="mt-2 text-[0.94rem] leading-relaxed text-[#4A5568]">
              {sentNote(result.sent)}
            </p>

            <div className="mt-6 grid gap-6 sm:grid-cols-[minmax(0,1fr)_200px]">
              <div className="min-w-0">
                <p className={labelClass}>Your link</p>
                <div className="flex min-w-0 items-center gap-2">
                  <a
                    href={result.link}
                    className="min-w-0 flex-1 truncate rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3 font-bold text-[#0066CC] no-underline hover:underline"
                  >
                    {result.link}
                  </a>
                  <button
                    type="button"
                    onClick={() => copy(result.link, 'link')}
                    className="inline-flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 font-bold text-[#1A1A2E] hover:border-[#FF6B00]"
                  >
                    {copied === 'link' ? <Check className="h-4 w-4 text-[#166534]" /> : <Copy className="h-4 w-4" />}
                    {copied === 'link' ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <p className={`${labelClass} mt-5`}>Your promo code</p>
                <div className="flex items-center gap-2">
                  <span className="rounded-xl border border-[#FFD0AD] bg-[#FFF8F3] px-3.5 py-2.5 text-[1.05rem] font-extrabold tracking-wide text-[#9A3412]">
                    {result.partner.promoCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => copy(result.partner.promoCode, 'code')}
                    className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 font-bold text-[#1A1A2E] hover:border-[#FF6B00]"
                  >
                    {copied === 'code' ? <Check className="h-4 w-4 text-[#166534]" /> : <Copy className="h-4 w-4" />}
                    {copied === 'code' ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div className="mt-6 flex flex-wrap gap-2 text-[0.84rem] font-semibold">
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 ${result.sent.emailed ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]' : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]'}`}>
                    <Mail className="h-4 w-4" aria-hidden="true" /> {result.sent.emailed ? 'Email sent' : 'Email not sent'}
                  </span>
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 ${result.sent.texted ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]' : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]'}`}>
                    <MessageSquare className="h-4 w-4" aria-hidden="true" /> {result.sent.texted ? 'Text sent' : 'Text not sent'}
                  </span>
                </div>
              </div>

              <div className="justify-self-center rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
                <img src={result.qr} alt={`QR code for ${result.link}`} width={176} height={176} className="block h-[176px] w-[176px]" />
                <a
                  href={result.qr}
                  target="_blank"
                  rel="noopener"
                  className="mt-2 flex items-center justify-center gap-1.5 text-[0.82rem] font-bold text-[#0066CC] no-underline hover:underline"
                >
                  <Download className="h-4 w-4" aria-hidden="true" /> Save the QR code
                </a>
              </div>
            </div>

            <a
              href={result.link}
              className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#1A1A2E] px-6 py-3 font-bold text-white no-underline hover:bg-[#262642]"
            >
              Open my page <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </section>
        ) : (
          <form onSubmit={submit} className="relative mt-8 grid gap-4 rounded-3xl border border-[#E2E8F0] bg-white p-5 shadow-[0_12px_40px_rgba(10,20,40,0.06)] sm:p-8">
            <div aria-hidden="true" className="sr-only">
              <label>
                Website <input type="text" name="pg_leave_blank" tabIndex={-1} autoComplete="off" />
              </label>
            </div>

            <div>
              <label htmlFor="p-name" className={labelClass}>Name or handle</label>
              <input id="p-name" name="displayName" required maxLength={80} autoComplete="name" placeholder="e.g. Jalen Smith or @jalensolar" className={fieldClass} />
              <p className="mt-1.5 text-[0.8rem] text-[#64748B]">This shows at the top of your page. Your link uses it too.</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="p-kind" className={labelClass}>I am a…</label>
                <select id="p-kind" name="kind" defaultValue="spokesperson" className={fieldClass}>
                  <option value="spokesperson">Spokesperson</option>
                  <option value="model">Spokesmodel</option>
                  <option value="business">Business</option>
                  <option value="creator">Creator or influencer</option>
                </select>
              </div>
              <div>
                <label htmlFor="p-business" className={labelClass}>
                  Business name <span className="font-normal text-[#64748B]">(optional)</span>
                </label>
                <input id="p-business" name="businessName" maxLength={120} autoComplete="organization" placeholder="e.g. Roy Effect Media" className={fieldClass} />
              </div>
            </div>

            <div>
              <label htmlFor="p-code" className={labelClass}>Promo code</label>
              <input
                id="p-code"
                name="promoCode"
                required
                maxLength={40}
                placeholder="e.g. JALEN10"
                autoCapitalize="characters"
                className={`${fieldClass} uppercase`}
              />
              <p className="mt-1.5 text-[0.8rem] text-[#64748B]">Letters and numbers. Every visitor from your page is tagged with this code.</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="p-email" className={labelClass}>Email</label>
                <input id="p-email" name="email" type="email" required maxLength={254} autoComplete="email" placeholder="you@domain.com" className={fieldClass} />
              </div>
              <div>
                <label htmlFor="p-phone" className={labelClass}>Phone number</label>
                <input id="p-phone" name="phone" type="tel" required maxLength={40} autoComplete="tel" inputMode="tel" placeholder="(832) 555-0199" className={fieldClass} />
              </div>
            </div>

            {error && (
              <p role="alert" className="m-0 rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-[0.92rem] font-semibold text-[#991B1B]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={sending}
              className="mt-1 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#FF6B00] px-6 font-bold text-white shadow-[0_10px_25px_rgba(255,107,0,0.3)] transition hover:bg-[#E85F00] disabled:opacity-60 sm:w-auto"
            >
              {sending ? (
                <>
                  <QrCode className="h-5 w-5 animate-pulse" aria-hidden="true" /> Making your page…
                </>
              ) : (
                <>
                  Make my page and QR code <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
            <p className="m-0 text-[0.8rem] leading-relaxed text-[#64748B]">
              We text and email the link and QR code to you. By signing up you agree to be contacted by The Power Genie.
            </p>
          </form>
        )}
      </main>
    </div>
  );
}
