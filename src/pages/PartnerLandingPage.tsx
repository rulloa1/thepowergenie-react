import { useEffect, useState } from 'react';
import App from '../App';
import type { PartnerIdentity } from '../lib/partners';

/** `generic` means the lookup failed, so the site still opens without a partner name. */
type State =
  | { kind: 'loading' }
  | { kind: 'ready'; partner: PartnerIdentity }
  | { kind: 'generic' };

/**
 * A partner's personified page at /p/<slug>. The page loads the partner, puts
 * their name and promo code on the referral, then renders the full site: the
 * top says "<Name> presents the PowerGenie Experience" and the last stop of the
 * scroll is the form where a visitor enters their details.
 *
 * A shared link never dead-ends: if the lookup fails, the full site still opens
 * with a generic PowerGenie banner.
 */
export default function PartnerLandingPage({ slug }: { slug: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let live = true;
    (async () => {
      let partner: PartnerIdentity | null = null;
      try {
        const response = await fetch(`/api/partner?slug=${encodeURIComponent(slug)}`);
        if (response.ok) {
          const payload = (await response.json()) as { partner?: PartnerIdentity };
          const found = payload.partner;
          if (found?.displayName && found?.ref) partner = found;
        }
      } catch {
        // The generic page below is the fallback for every failure.
      }
      if (!live) return;
      if (!partner) {
        setState({ kind: 'generic' });
        return;
      }
      // The booking form reads ?ref= and ?promo= and attaches them to the lead,
      // so set them before App mounts and reads the URL.
      const url = new URL(window.location.href);
      url.searchParams.set('ref', partner.displayName);
      url.searchParams.set('promo', partner.promoCode);
      window.history.replaceState({}, '', url.toString());
      document.title = `${partner.displayName} presents the PowerGenie Experience — The Power Genie`;
      setState({ kind: 'ready', partner });
    })();
    return () => {
      live = false;
    };
  }, [slug]);

  if (state.kind === 'ready') return <App partner={state.partner} />;
  if (state.kind === 'generic') return <App partnerPage />;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F7FB] px-5 py-16 text-[#1A1A2E]">
      <p className="m-0 text-[0.95rem] font-semibold text-[#4A5568]" role="status">
        Opening the PowerGenie Experience…
      </p>
    </div>
  );
}
