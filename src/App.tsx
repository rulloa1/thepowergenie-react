import React, { lazy, Suspense, useMemo, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Mail, Phone, Calendar, ArrowUpRight, Sparkles, Link2, Users, House } from 'lucide-react';
import ScrollWorld from './components/ScrollWorld';
import BrandPage from './components/BrandPage';
import Toast from './components/Toast';
import OriginStory from './components/OriginStory';
import { LanguageSwitcher, fill, useLang, type Strings } from './i18n';
import { useVisitorPlace } from './lib/useVisitorPlace';
import type { SectionText } from './components/ScrollWorld';
import { readBookingReferral } from './hub/bookingReferral';
import PartnerSignup from './components/PartnerSignup';
import { usePartner } from './lib/partner';
import { supabaseConfigured } from './lib/supabaseEnv';
import type { Presenter } from './components/ScrollWorld';
import { isPartnerSignupPath, partnerSlugFromPath } from '../shared/partner';

const PRESENTS = 'presents the PowerGenie Experience';
const ASSET_PATH = /^assets(?:-v[0-9]+)?\//;

/**
 * The scene media and logo paths are written relative ("assets/..."), which only works on
 * one-segment pages. Partner pages live at /p/<slug>, so make every asset path start at
 * the site root. Same files, same URLs on "/".
 */
function rootAssets<T>(value: T): T {
  if (typeof value === 'string') return (ASSET_PATH.test(value) ? `/${value}` : value) as T;
  if (Array.isArray(value)) return value.map(rootAssets) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rootAssets(entry)])) as T;
  }
  return value;
}
const PARTNER_CTA = 'Get your partner link';

const EmbeddedBooking = lazy(() => import('./hub/BookingPage'));

function partnerDetail(partner: { businessName: string | null; promoCode: string | null }): string | undefined {
  const parts = [partner.businessName, partner.promoCode ? `Promo code ${partner.promoCode}` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * Referral links (`/?ref=NAME&state=TX`) open this homepage with the booking form embedded
 * in the quote panel, so every "Book" button scrolls there and the lead keeps its referral tag.
 */
function bookingHref(referral: { rep: string }): string {
  if (!referral.rep) return '/book';
  // Without the Supabase keys the quote panel shows the Sunrun form, which has no #book anchor.
  return supabaseConfigured ? '#book' : '#quote';
}

function withBookingHref(base: Config, href: string): Config {
  if (href === '/book') return base;
  return {
    ...base,
    cta: base.cta && base.cta.href === '/book' ? { ...base.cta, href } : base.cta,
    sections: base.sections.map((section) => section.cta ? {
      ...section,
      cta: {
        primary: section.cta.primary?.href === '/book' ? { ...section.cta.primary, href } : section.cta.primary,
        secondary: section.cta.secondary?.href === '/book' ? { ...section.cta.secondary, href } : section.cta.secondary,
      },
    } : section),
  } as Config;
}
import { Config } from './types';
import LegalFooter from './components/LegalFooter';
import { openAssistant } from './lib/openAssistant';
import {
  assistantBrandFromView,
  isBrandPage,
  referralBrandFromLocation,
  marketingViewFromLocation,
  marketingViewHref,
  type MarketingView,
} from './lib/siteRoutes';


/**
 * The Powerwall-charging and Powerwall-to-EV scenes. Their clips come from
 * scripts/fetch-garage-scenes.sh (committed). Set false to drop both scenes
 * and restore the original battery scene.
 */
const GARAGE_SCENES_READY = true;
const GARAGE_IDS = new Set(['charging', 'ev']);

const config: Config = {
  brand: { name: 'The Power Genie', href: '#top', logo: 'assets/brand/power-genie-lockup.webp' },
  mobileClipsUseDesktopFraming: true,
  diveScroll: 1.5,
  connScroll: 1.4,
  hint: 'scroll to explore',
  nav: true,
  atmosphere: true,
  cta: { label: 'Book a free consultation', href: '/book' },
  sections: [
    {
      id: 'sun',
      label: 'The Source',
      still: 'assets-v2/stills/01-sun.webp',
      stillMobile: 'assets-v2/stills/01-sun-m.webp',
      clip: 'assets-v2/vid/encoded/01-sun-loop.mp4',
      clipMobile: 'assets-v2/vid/mobile/01-sun-loop.mp4',
      // Dive in, then ease back out so the section ends on its connector's first frame.
      scroll: 2.4,
      linger: 0.4,
      accent: '#FF6B00',
      eyebrow: 'Texas Solar Generation',
      title: 'Could solar fit your Texas home?',
      body: 'Review your electricity use, roof, and solar and battery options with Horace Lawrence, your Sunrun solar advisor. Get a personalized assessment with no obligation.',
      tags: ['Personalized assessment', 'No obligation', 'Bill optional to book'],
      cta: {
        primary: { label: 'Book a free consultation', href: '/book' },
        secondary: { label: 'Meet your solar advisor', href: '#quote' },
      }
    },
    {
      id: 'roof',
      label: 'Your Roof',
      still: 'assets-v2/stills/02-roof.webp',
      stillMobile: 'assets-v2/stills/02-roof-m.webp',
      clip: 'assets-v2/vid/encoded/02-roof-loop.mp4',
      clipMobile: 'assets-v2/vid/mobile/02-roof-loop.mp4',
      scroll: 2.4,
      linger: 0.4,
      accent: '#0066CC',
      eyebrow: 'Sleek Design & Sunrun Elegance',
      title: 'Sleek Front Skirt & Sunrun Shine',
      body: 'Flush all-black solar panels framed by a custom aerodynamic front skirt trim that conceals all mounting brackets for a luxury finish. As the sun sweeps overhead, the Sunrun mark gleams across the glass.',
      tags: ['Sleek Front Skirt', 'Sunrun Brand Shine', '25-Year Warranty']
    },
    {
      id: 'battery',
      label: 'Your Powerwall',
      still: 'assets-v2/stills/03-battery.webp',
      stillMobile: 'assets-v2/stills/03-battery-m.webp',
      clip: 'assets-v2/vid/encoded/03-battery-loop.mp4',
      clipMobile: 'assets-v2/vid/mobile/03-battery-loop.mp4',
      scroll: 2.0,
      linger: 0.35,
      accent: '#10B981',
      eyebrow: 'In your garage',
      title: 'Meet your Tesla Powerwall',
      body: 'Your home battery mounts on the garage wall, ready to store the power your roof makes.'
    },
    {
      // Starts on 03-battery's last frame (the Powerwall close-up), so no connector is needed.
      id: 'charging',
      label: 'Daytime charging',
      energyFlow: 'charging',
      still: 'assets-v2/stills/03b-charging.webp',
      stillMobile: 'assets-v2/stills/03b-charging-m.webp',
      clip: 'assets-v2/vid/encoded/03b-charging.mp4',
      clipMobile: 'assets-v2/vid/mobile/03b-charging.mp4',
      scroll: 2.0,
      linger: 0.4,
      accent: '#22C55E',
      eyebrow: 'Daylight',
      title: 'Solar energy charges the battery',
      body: 'When your panels make more electricity than your home needs, the extra energy charges your Tesla Powerwall for later.'
    },
    {
      // Starts on 03b-charging's last frame and lands back on the Powerwall close-up, where c03 begins.
      id: 'ev',
      label: 'Charge your EV',
      still: 'assets-v2/stills/03c-ev.webp',
      stillMobile: 'assets-v2/stills/03c-ev-m.webp',
      clip: 'assets-v2/vid/encoded/03c-ev.mp4',
      clipMobile: 'assets-v2/vid/mobile/03c-ev.mp4',
      scroll: 2.2,
      linger: 0.4,
      accent: '#38BDF8',
      eyebrow: 'Battery to car',
      title: 'Sunshine in your tank',
      body: 'Stored solar can charge your electric car right in the garage, so the sunlight from today drives you tomorrow.',
      tags: ['Solar-powered driving', 'Overnight charging', 'Fewer trips to the pump']
    },
    {
      id: 'home',
      label: 'After dark',
      energyFlow: 'discharging',
      still: 'assets-v2/stills/04-home.webp',
      stillMobile: 'assets-v2/stills/04-home-m.webp',
      clip: 'assets-v2/vid/encoded/04-home-loop.mp4',
      clipMobile: 'assets-v2/vid/mobile/04-home-loop.mp4',
      scroll: 2.4,
      linger: 0.4,
      accent: '#FFF8F0',
      eyebrow: 'After sunset',
      title: 'Stored energy powers your home',
      body: 'After dark, the Powerwall can send stored electricity to your home. How long it lasts depends on the available charge and how much power you’re using.'
    },
    {
      id: 'community',
      label: 'Community',
      still: 'assets-v2/stills/05-community.webp',
      stillMobile: 'assets-v2/stills/05-community-m.webp',
      clip: 'assets-v2/vid/encoded/05-community-loop.mp4',
      clipMobile: 'assets-v2/vid/mobile/05-community-loop.mp4',
      scroll: 2.4,
      linger: 0.4,
      accent: '#4CAF50',
      eyebrow: 'Gas-Genie Fuel Rewards',
      title: 'Gas Credits Straight to Your Wallet',
      body: 'Clean solar that pays at the pump. Earn monthly Gas-Genie fuel credits and utility cashback deposited directly into your digital wallet, putting cash back into customer pockets every month.',
      tags: ['Gas Credits in Wallet', 'Monthly Fuel Savings', 'Utility Cash Back']
    },
    {
      id: 'cta',
      label: 'Get Started',
      scroll: 0.65,
      still: 'assets-v2/stills/06-cta.webp',
      stillMobile: 'assets-v2/stills/06-cta-m.webp',
      clip: 'assets-v2/vid/encoded/06-cta-loop.mp4',
      clipMobile: 'assets-v2/vid/mobile/06-cta-loop.mp4',
      accent: '#FF6B00',
      eyebrow: 'Energy Independence',
      title: 'Your Zero-Down Solar Sanctuary',
      body: 'Own your power with $0 down Sunrun solar + Tesla Powerwall battery storage. Charge your EV on sunlight, enjoy 24/7 whole-home backup, and earn monthly gas credits.',
      tags: ['Zero Down', 'Tesla Powerwall Included', 'Gas Credits Active'],
      cta: {
        primary: { label: 'Book a free consultation', href: '/book' },
        secondary: { label: 'Meet your solar advisor', href: '#quote' },
      }
    }
  ],
  // Frame-matched flights: each starts on a scene's last frame and lands on the next scene's first.
  // Community -> CTA already lines up, so that seam stays a short dissolve.
  connectors: [
    'assets-v2/vid/encoded/c01-sun-roof-v2.mp4',
    'assets-v2/vid/encoded/c02-roof-battery-v2.mp4',
    ...(GARAGE_SCENES_READY ? [null, null] : []), // battery -> charging -> ev share frames
    'assets-v2/vid/encoded/c03-battery-home-v2.mp4',
    'assets-v2/vid/encoded/c04-home-community-v2.mp4',
    null,
  ],
  connectorsMobile: [
    'assets-v2/vid/mobile/c01-sun-roof-v2.mp4',
    'assets-v2/vid/mobile/c02-roof-battery-v2.mp4',
    ...(GARAGE_SCENES_READY ? [null, null] : []),
    'assets-v2/vid/mobile/c03-battery-home-v2.mp4',
    'assets-v2/vid/mobile/c04-home-community-v2.mp4',
    null,
  ]
};

/** Translated flight text; `{place}` becomes the visitor's city (Texas) or state, else "Texas". */
function sectionText(t: Strings, place: string, bookHref: string, bookLabel = t.book, showAdvisor = true): Record<string, SectionText> {
  const values = { place: place || 'Texas' };
  const out: Record<string, SectionText> = {};
  for (const [id, copy] of Object.entries(t.sections)) {
    out[id] = {
      label: copy.label,
      eyebrow: fill(copy.eyebrow, values),
      title: fill(copy.title, values),
      body: copy.body,
      ...(copy.tags ? { tags: copy.tags } : {}),
    };
  }
  if (!GARAGE_SCENES_READY) out.battery = out.charging;
  for (const id of ['sun', 'cta']) {
    out[id] = {
      ...out[id],
      cta: {
        primary: { label: bookLabel, href: bookHref },
        secondary: showAdvisor ? { label: t.meetAdvisor, href: '#quote' } : undefined,
      },
    };
  }
  return out;
}

if (!GARAGE_SCENES_READY) {
  // Until then the battery scene keeps its original job: showing solar charging the Powerwall.
  config.sections = config.sections
    .filter((section) => !GARAGE_IDS.has(section.id))
    .map((section) => section.id === 'battery' ? { ...section, label: 'Daytime charging', energyFlow: 'charging' } : section);
}

// Main application component
export default function App() {
  const [referral] = useState(() => readBookingReferral(new URLSearchParams(window.location.search), window.location.pathname));
  // /partners: the full site, with the partner sign-up at the bottom instead of the quote panel.
  const [partnerSignup] = useState(() => isPartnerSignupPath(window.location.pathname));
  // /p/<slug>: the full site under "<name> presents the PowerGenie Experience"; bookings carry the slug as ref.
  const [partnerSlug] = useState(() => partnerSlugFromPath(window.location.pathname));
  const { partner, loaded: partnerLoaded } = usePartner(partnerSlug);
  const partnerName = partner?.displayName ?? null;
  const bookHref = partnerSignup ? '#partner-signup' : bookingHref(referral);
  const [worldConfig] = useState(() => withBookingHref(rootAssets(config), bookHref));
  const { t } = useLang();
  const bookLabel = partnerSignup ? PARTNER_CTA : t.book;
  const place = useVisitorPlace();
  const worldText = useMemo(() => {
    const copy = sectionText(t, place.name, bookHref, bookLabel, !partnerSignup);
    if (partnerSignup) copy.sun = { ...copy.sun, eyebrow: 'HOUSTON SOLAR GENERATION', title: 'Could solar fit your Houston home?', body: 'Review your electricity use, roof, and solar and battery options with Horace Lawrence, your Sunrun solar advisor. Get a personalized, no-obligation assessment.' };
    return copy;
  }, [t, place.name, bookHref, bookLabel, partnerSignup]);
  const presenter: Presenter | undefined = partnerSignup
    ? { eyebrow: 'THE POWER GENIE PARTNER NETWORK', name: 'Your Name. Your Network. Your Power.', line: 'A personalized solar referral page and shareable link', cta: { label: `${PARTNER_CTA} →`, href: '#partner-signup' } }
    : partner ? { eyebrow: 'A personal invitation', name: partner.displayName, line: PRESENTS, detail: partnerDetail(partner), ribbon: true }
      // An unknown or broken slug still opens the full site, under a generic banner.
      : partnerSlug && partnerLoaded ? { eyebrow: 'The PowerGenie Experience', name: 'The Power Genie', line: PRESENTS, ribbon: true } : undefined;
  // Booking needs the site's Supabase keys. Without them, partner and ?ref= visitors get the Sunrun form instead of a dead end.
  const embedBooking = Boolean(referral.rep) && supabaseConfigured;

  useEffect(() => {
    if (!partnerName && !partnerSignup) return;
    const previous = document.title;
    document.title = partnerName ? `${partnerName} ${PRESENTS}` : 'Become a PowerGenie partner';
    return () => { document.title = previous; };
  }, [partnerName, partnerSignup]);
  const [source, setSource] = useState<string | null>(null);
  const [view, setView] = useState<MarketingView>(() =>
    marketingViewFromLocation(window.location.pathname, window.location.search),
  );
  // Mount the third-party form only when the visitor explicitly requests it.
  const quoteRef = useRef<HTMLElement>(null);
  const [formReady, setFormReady] = useState(false);
  const [quoteInView, setQuoteInView] = useState(false);
  const [toast, setToast] = useState<{ isVisible: boolean; message: string; submessage?: string }>({
    isVisible: false,
    message: '',
    submessage: ''
  });

  useEffect(() => {
    const allowed = new Set(['celebrity-solar', 'hip-hop-solar', 'gas-genie']);
    const params = new URLSearchParams(window.location.search);
    const incoming = params.get('source');
    const pageBrand = referralBrandFromLocation(window.location.pathname);

    let currentSource = allowed.has(incoming || '') ? incoming : pageBrand;
    
    try {
      if (currentSource) {
        sessionStorage.setItem('powergenie-source', currentSource);
      } else {
        currentSource = sessionStorage.getItem('powergenie-source');
      }
    } catch (e) {
      // Fallback
    }
    
    if (currentSource && allowed.has(currentSource)) {
      setSource(currentSource);
    }
  }, []);

  useEffect(() => {
    const syncView = () => {
      setView(marketingViewFromLocation(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', syncView);
    return () => window.removeEventListener('popstate', syncView);
  }, []);

  useEffect(() => {
    const href = marketingViewHref(view, new URL(window.location.href));
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const legacyQuery = new URLSearchParams(window.location.search).has('view');
    if ((view !== 'journey' || legacyQuery) && current !== href) {
      window.history.replaceState({}, '', href);
    }
  }, [view]);

  useEffect(() => {
    const el = quoteRef.current;
    if (!el || view !== 'journey') {
      setQuoteInView(false);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      setQuoteInView(entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.12));
    }, { threshold: [0, 0.12, 0.4] });
    io.observe(el);
    return () => io.disconnect();
  }, [view]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('quote-in-view', quoteInView);
    root.classList.toggle('pg-mobile-cta', view === 'journey' && !quoteInView);
    root.dataset.pgBrand = assistantBrandFromView(view);
    return () => {
      root.classList.remove('quote-in-view', 'pg-mobile-cta');
    };
  }, [quoteInView, view]);

  const triggerToast = (message?: string, submessage?: string) => {
    if (!message) return;
    setToast({ isVisible: true, message, submessage });

  };

  const getSalesforceUrl = (baseUrl: string) => {
    try {
      const url = new URL(baseUrl);
      if (source) {
        url.searchParams.set('utm_source', source);
        url.searchParams.set('utm_medium', 'brand_site');
        url.searchParams.set('utm_campaign', 'power_genie');
      }
      return url.href;
    } catch (e) {
      return baseUrl;
    }
  };

  const handleNavigate = (newView: string) => {
    const next: MarketingView = newView === 'journey' || isBrandPage(newView) ? newView : 'journey';
    const href = marketingViewHref(next, new URL(window.location.href));
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const applyNav = () => {
      setView(next);
      window.scrollTo(0, 0);
      if (current !== href) window.history.pushState({}, '', href);
    };

    if (typeof document !== 'undefined' && 'startViewTransition' in document) {
      (document as any).startViewTransition(applyNav);
    } else {
      applyNav();
    }
  };

  if (view !== 'journey') {
    return (
      <>
        <BrandPage
          id={view}
          onNavigate={handleNavigate} 
          getSalesforceUrl={getSalesforceUrl} 
          onQuoteClick={triggerToast}
        />
        <LegalFooter />
      </>
    );
  }

  return (
    <div className="relative">
      <main id="world">
        <ScrollWorld
          config={worldConfig}
          text={worldText}
          hint={t.hint}
          ctaLabel={bookLabel}
          presenter={presenter}
          topbarExtra={<LanguageSwitcher />}
          hasFollowingContent
          onNavigateBrands={() => handleNavigate('brands')}
        />
      </main>

      {partnerSignup && (
        <section aria-labelledby="partner-steps-title" className="relative overflow-hidden bg-[linear-gradient(180deg,#EAF5FF_0%,#F7FAFE_100%)] px-5 py-16 text-[#10264D] sm:px-8 sm:py-20">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-3xl text-center">
              <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.22em] text-[#C45A12]">A simple way to grow together</p>
              <h2 id="partner-steps-title" className="m-0 text-[clamp(2rem,5vw,3.5rem)] font-extrabold leading-[1.02] tracking-tight">Turn your connections into new possibilities.</h2>
              <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[#34496A] sm:text-lg">Get a personal page, share it with people you know, and help homeowners explore their solar options with a local advisor.</p>
            </div>
            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {[
                { icon: Link2, number: '01', title: 'Get your link', body: 'Create your partner page with your name and details.' },
                { icon: Users, number: '02', title: 'Share your network', body: 'Send your page by text, email, or social media.' },
                { icon: House, number: '03', title: 'Connect homeowners', body: 'Help interested homeowners request a personalized assessment.' },
              ].map(({ icon: Icon, number, title, body }) => (
                <article key={number} className="rounded-3xl border border-[#B8D4F2] bg-white/85 p-7 shadow-[0_16px_45px_rgba(16,38,77,0.07)]">
                  <div className="flex items-center justify-between">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#EAF3FF] text-[#10264D]"><Icon className="h-7 w-7" aria-hidden="true" /></span>
                    <span className="text-sm font-extrabold tracking-[0.16em] text-[#C45A12]">{number}</span>
                  </div>
                  <h3 className="mb-2 mt-6 text-xl font-extrabold">{title}</h3>
                  <p className="m-0 leading-relaxed text-[#52647E]">{body}</p>
                </article>
              ))}
            </div>
            <div className="mt-10 text-center">
              <a href="#partner-signup" className="inline-flex min-h-14 items-center justify-center gap-3 rounded-full bg-[#10264D] px-8 py-4 text-base font-bold text-white no-underline shadow-[0_12px_30px_rgba(16,38,77,0.22)] transition hover:-translate-y-0.5 hover:bg-[#193867] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] focus-visible:ring-offset-2">
                <ArrowUpRight className="h-5 w-5 text-[#FF9A22]" aria-hidden="true" /> Get Your Partner Link
              </a>
            </div>
          </div>
        </section>
      )}

      <OriginStory />

      {/* Mobile Fixed CTA. Hidden once the quote is on screen so it does not cover the form. */}
      {!quoteInView && (
      <div className="sm:hidden fixed z-60 left-4 right-4 bottom-[max(12px,env(safe-area-inset-bottom))] pointer-events-none">
        <a 
          href={bookHref}
          className="quote-cta-mobile flex items-center justify-center gap-2.5 min-h-[52px] w-full bg-[#1A1A2E] text-white font-bold rounded-full shadow-[0_10px_25px_rgba(26,26,46,0.35)] hover:bg-[#262642] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-200 pointer-events-auto no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2"
        >
          <Calendar className="w-5 h-5 text-[#FF8A2B]" aria-hidden="true" />
          <span>{bookLabel}</span>
        </a>
      </div>
      )}

      <Toast 
        isVisible={toast.isVisible}
        onClose={() => setToast(prev => ({ ...prev, isVisible: false }))}
        message={toast.message}
        submessage={toast.submessage}
      />

      {partnerSignup ? (
      <PartnerSignup ref={quoteRef} />
      ) : (
      <section ref={quoteRef} className="quote-panel relative z-45 bg-[#F6F7FB] text-[#1A1A2E] p-[calc(clamp(84px,10vw,112px)+env(safe-area-inset-top))_clamp(16px,5vw,64px)_calc(40px+env(safe-area-inset-bottom))]" id="quote" aria-labelledby="quote-title" tabIndex={-1}>
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6B00]/10 border border-[#FF6B00]/20 mb-3">
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF6B00] animate-pulse" aria-hidden="true" />
          <p className="quote-panel__eyebrow m-0 text-[0.72rem] font-bold tracking-[0.14em] uppercase text-[#A84300]">{t.quote.eyebrow}</p>
        </div>
        <h2 id="quote-title" className="m-0 mb-4 text-[#1A1A2E] font-bold text-[clamp(1.85rem,3.8vw,2.8rem)] tracking-tight leading-[1.08]">{place.name ? fill(t.quote.titlePlace, { place: place.name }) : t.quote.title}</h2>
        {partner && (
          <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="partner-quote-line">
            <p className="m-0 text-[1rem] text-[#4A5568]">
              Presented by{' '}
              <strong className="font-extrabold text-transparent bg-clip-text bg-[linear-gradient(100deg,#FF6B00,#C24E00)]">{partner.displayName}</strong>
              {partner.businessName && <span className="text-[#4A5568]"> · {partner.businessName}</span>}
            </p>
            {partner.promoCode && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B00]/30 bg-[#FFF4EA] px-3 py-1 text-[0.8rem] font-bold tracking-[0.04em] text-[#A84300]">
                Promo code <span className="font-mono">{partner.promoCode}</span>
              </span>
            )}
          </div>
        )}
        <div className="mb-7">
          <button
            type="button"
            data-testid="book-consult"
            onClick={() => { window.location.href = bookHref; }}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-full bg-[#C24E00] text-white font-bold shadow-[0_8px_20px_rgba(255,107,0,0.28)] hover:bg-[#B34700] hover:shadow-[0_12px_28px_rgba(255,107,0,0.38)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F6F7FB]"
          >
            <Calendar className="w-4 h-4 text-white" aria-hidden="true" />
            <span>{t.book}</span>
          </button>
        </div>
        <div className="quote-panel__grid grid grid-cols-1 md:grid-cols-[minmax(280px,360px)_1fr] gap-[clamp(20px,3vw,40px)] items-start max-w-[1280px]">
          <aside className="rep-card relative overflow-hidden bg-[#0B2233] text-[#F7FBFF] rounded-[22px] p-[28px_26px] shadow-[0_16px_40px_rgba(10,20,40,0.22)] border border-white/10" aria-label="Your Sunrun solar expert">
            <div className="absolute top-0 right-0 w-36 h-36 bg-[radial-gradient(circle_at_100%_0%,rgba(255,107,0,0.18),transparent_70%)] pointer-events-none" />
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FF6B00]/15 text-[#FF8A2B] border border-[#FF6B00]/30">
                <Sparkles className="w-3 h-3 text-[#FF8A2B]" aria-hidden="true" />
                {t.quote.badge}
              </span>
            </div>
            <p className="rep-card__name m-0 text-[1.4rem] font-bold tracking-tight text-white">Horace Lawrence</p>
            <p className="rep-card__role m-0 mt-1 text-[0.88rem] font-semibold text-[#FFD1A8]">{t.quote.role}</p>
            <p className="m-0 mt-0.5 mb-[18px] text-[0.88rem] text-[#A9C1D6]">{t.quote.company}</p>
            <ul className="rep-card__contact grid gap-2 m-0 mb-5 p-0 list-none">
              <li>
                <a href="mailto:horace.lawrence@sunrun.com" className="inline-flex items-center gap-[10px] text-white font-semibold text-[0.95rem] no-underline break-all px-2.5 py-1.5 -mx-2.5 rounded-lg hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A2B]">
                  <Mail className="flex-none w-[18px] h-[18px] text-[#FF8A2B]" />
                  horace.lawrence@sunrun.com
                </a>
              </li>
              <li>
                <a href="tel:+15102417007" className="inline-flex items-center gap-[10px] text-white font-semibold text-[0.95rem] no-underline break-all px-2.5 py-1.5 -mx-2.5 rounded-lg hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A2B]">
                  <Phone className="flex-none w-[18px] h-[18px] text-[#FF8A2B]" />
                  510-241-7007
                </a>
              </li>
            </ul>
            <p className="rep-card__intro m-0 mb-[14px] text-[0.95rem] leading-[1.55] text-[#D9E6F2]">{t.quote.intro}</p>
            <ul className="rep-card__why grid gap-[12px] m-0 p-0 list-none">
              {t.quote.promises.map((item) => (
                <li key={item} className="relative pl-[26px] text-[0.92rem] leading-[1.45] text-[#F7FBFF] before:content-[''] before:absolute before:left-0 before:top-[0.32em] before:w-[14px] before:h-[14px] before:rounded-full before:bg-[#FF6B00] before:shadow-[inset_0_0_0_4px_#0B2233]">{item}</li>
              ))}
            </ul>
            <p className="m-0 mt-4 text-[0.75rem] leading-relaxed text-[#8FAEC7]">{t.quote.footnote}</p>
          </aside>
          {embedBooking ? (
          <div className="quote-panel__formwrap min-w-0 rounded-[22px] border border-[#1A1A2E]/8 shadow-[0_16px_40px_rgba(10,20,40,0.1)]" id="book">
            <Suspense fallback={<p className="m-0 p-8 text-center text-[#4A5568]">{t.quote.loadingForm}</p>}>
              <EmbeddedBooking embedded />
            </Suspense>
          </div>
          ) : (
          <div className="quote-panel__formwrap bg-white rounded-[22px] overflow-hidden border border-[#1A1A2E]/8 shadow-[0_16px_40px_rgba(10,20,40,0.1)]">
            {formReady ? (
              <iframe
                className="quote-panel__frame block w-full h-[min(900px,82vh)] border-0 bg-white"
                title="Sunrun quote request form"
                src={getSalesforceUrl("https://sunrun.my.salesforce-sites.com/purl/?srep=/powergenie#form-group")}
                referrerPolicy="strict-origin-when-cross-origin"
              ></iframe>
            ) : (
              <div className="quote-panel__frame flex flex-col w-full p-6 text-center items-center justify-center gap-3 bg-white text-[0.95rem] text-[#4A5568]">
                <h3 className="text-xl font-bold text-[#1A1A2E]">{t.quote.formTitle}</h3>
                <p className="max-w-[46ch]">{t.quote.formBody}</p>
                <button type="button" onClick={() => setFormReady(true)} className="min-h-11 rounded-full bg-[#1A1A2E] px-6 py-3 font-semibold text-white hover:bg-[#262642] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2">{t.quote.formOpen}</button>
              </div>
            )}
            <p className="quote-panel__alt m-0 p-[14px_20px] text-[0.88rem] text-[#4A5568] bg-[#FAFAFC] border-t border-[rgba(26,26,46,0.06)] flex items-center justify-between flex-wrap gap-2">
              <span>{t.quote.preferSunrun}</span>
              <a href={getSalesforceUrl("https://sunrun.my.salesforce-sites.com/purl/?srep=/powergenie")} target="_blank" rel="noopener" className="text-[#0066CC] font-semibold hover:underline inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] rounded">
                <span>{t.quote.newTab}</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </p>
          </div>
          )}
        </div>
        <div className="mt-8 max-w-[1280px]">
          <a
            href={bookHref}
            className="group inline-flex items-center gap-3 px-5 py-3.5 rounded-2xl bg-white border border-[#1A1A2E]/8 shadow-[0_4px_16px_rgba(10,20,40,0.06)] hover:border-[#0066CC]/30 hover:shadow-[0_8px_24px_rgba(0,102,204,0.12)] hover:-translate-y-0.5 transition-all duration-200 no-underline text-[#1A1A2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            <span className="flex items-center justify-center w-8 h-8 rounded-full bg-[#0066CC]/10 text-[#0066CC] group-hover:bg-[#0066CC] group-hover:text-white transition-colors">
              <Calendar className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="font-semibold text-[0.95rem] text-[#0066CC] group-hover:underline">
              {t.quote.calendar}
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#0066CC] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" aria-hidden="true" />
          </a>
        </div>
        <section className="mt-10 max-w-[900px] space-y-4" aria-labelledby="solar-questions">
          <h2 id="solar-questions" className="text-2xl font-bold">{t.quote.faqTitle}</h2>
          {t.quote.faq.map(([question, answer]) => (
            <details key={question} className="rounded-xl border border-[#1A1A2E]/10 bg-white p-5">
              <summary className="cursor-pointer font-semibold">{question}</summary>
              <p className="mt-3 leading-relaxed text-[#4A5568]">{answer}</p>
            </details>
          ))}
          <button type="button" onClick={() => openAssistant('bill')} className="min-h-11 font-semibold text-[#0066CC] underline">{t.quote.uploadBill}</button>
        </section>
        <LegalFooter homeChrome />
      </section>
      )}
    </div>
  );
}
