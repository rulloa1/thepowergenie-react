/** Client routes for the public site. Old /node booking URLs redirect to the Referral Hub. */

export type SitePage = 'privacy' | 'terms' | 'book' | 'bill' | 'usage' | 'dashboard' | 'homeowner' | 'room' | 'partner-signup' | 'partner' | 'marketing';

/** Brand family pages rendered by the marketing app. Gas Genie is reachable; its service stays marked coming soon. */
export const BRAND_PAGES = ['brands', 'celebrity-solar', 'hip-hop-solar', 'gas-genie'] as const;

export type BrandPageId = (typeof BRAND_PAGES)[number];

export type MarketingView = 'journey' | BrandPageId;

export function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export function isBrandPage(value: string | null | undefined): value is BrandPageId {
  return !!value && (BRAND_PAGES as readonly string[]).includes(value);
}

/** `/brands`, `/celebrity-solar`, `/hip-hop-solar`, and `/gas-genie`, including a trailing slash. */
export function brandPageFromPath(pathname: string): BrandPageId | null {
  const slug = normalizePath(pathname).slice(1);
  return isBrandPage(slug) ? slug : null;
}

/** Quote-form referral brands. The family index is a page, not a source. */
const REFERRAL_BRANDS = ['celebrity-solar', 'hip-hop-solar', 'gas-genie'] as const;

export type ReferralBrand = (typeof REFERRAL_BRANDS)[number];

export function isReferralBrand(value: string | null | undefined): value is ReferralBrand {
  return !!value && (REFERRAL_BRANDS as readonly string[]).includes(value);
}

/**
 * Legacy files such as `/celebrity-solar.html` still attribute the quote form.
 * They are not marketing routes; those stay extensionless (`/celebrity-solar`).
 */
export function legacyHtmlBrandSource(pathname: string): ReferralBrand | null {
  const file = pathname.split('/').pop() ?? '';
  if (!file.includes('.html')) return null;
  const slug = file.replace('.html', '');
  return isReferralBrand(slug) ? slug : null;
}

/** Extensionless brand paths, then legacy `.html` filenames. */
export function referralBrandFromLocation(pathname: string): ReferralBrand | null {
  const fromRoute = brandPageFromPath(pathname);
  if (isReferralBrand(fromRoute)) return fromRoute;
  return legacyHtmlBrandSource(pathname);
}

/**
 * Path wins over `?view=` so a refresh of `/celebrity-solar` stays on that page.
 * `?view=` remains for older links.
 */
export function marketingViewFromLocation(pathname: string, search: string): MarketingView {
  const fromPath = brandPageFromPath(pathname);
  if (fromPath) return fromPath;
  const view = new URLSearchParams(search).get('view');
  return isBrandPage(view) ? view : 'journey';
}

/** Canonical path for a marketing view. Drops `?view=` and keeps other query params. */
export function marketingViewHref(view: MarketingView, current: URL): string {
  const url = new URL(current.href);
  url.searchParams.delete('view');
  url.hash = '';
  url.pathname = view === 'journey' ? '/' : `/${view}`;
  const search = url.searchParams.toString();
  return url.pathname + (search ? `?${search}` : '');
}

/** Plain primary clicks stay in the SPA. Modified clicks follow the real href. */
export function shouldHandleClientNavigation(event: {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return event.button === 0
    && !event.defaultPrevented
    && !event.metaKey
    && !event.ctrlKey
    && !event.shiftKey
    && !event.altKey;
}

/** Matches the permanent Vercel redirects for the removed booking URLs. */
export function legacyNodeRedirect(path: string): '/book' | '/dashboard' | null {
  if (path === '/node/book') return '/book';
  if (path === '/node/dashboard') return '/dashboard';
  return null;
}

const HUB_ROOTS = new Set(['dashboard', 'pipeline', 'hub']);

/** `/dashboard`, `/pipeline`, and `/hub`, including a tab segment such as `/dashboard/chat`. */
export function isHubPath(path: string): boolean {
  const [root] = normalizePath(path).split('/').filter(Boolean);
  return !!root && HUB_ROOTS.has(root);
}

export type HubTab = 'leads' | 'chat' | 'files' | 'schedule' | 'conference' | 'partners';

const HUB_TABS = new Set<HubTab>(['leads', 'chat', 'files', 'schedule', 'conference', 'partners']);

function asHubTab(value: string | null | undefined): HubTab | null {
  return value && HUB_TABS.has(value as HubTab) ? value as HubTab : null;
}

/**
 * Tab for a Referral Hub URL. A path segment (`/dashboard/chat`) wins over `?tab=`,
 * so a refresh or a direct visit stays on that section. `/pipeline` opens Leads.
 */
export function hubTabFromLocation(pathname: string, search: string): HubTab {
  const parts = normalizePath(pathname).split('/').filter(Boolean);
  const root = parts[0];
  if (root && HUB_ROOTS.has(root)) {
    if (root === 'pipeline' && !parts[1]) return 'leads';
    const fromPath = asHubTab(parts[1]);
    if (fromPath) return fromPath;
  }
  return asHubTab(new URLSearchParams(search).get('tab')) ?? 'leads';
}

/** `/room` and `/room/:invite` — the client join page. The token is not a LiveKit room name. */
export function isRoomPath(path: string): boolean {
  const parts = normalizePath(path).split('/').filter(Boolean);
  return parts[0] === 'room' && parts.length <= 2;
}

export function roomInviteFromPath(pathname: string): string | null {
  const parts = normalizePath(pathname).split('/').filter(Boolean);
  if (parts[0] !== 'room' || parts.length !== 2) return null;
  return /^[A-Za-z0-9_-]{32,80}$/.test(parts[1]) ? parts[1] : null;
}

const PARTNER_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** The partner handle in `/p/<slug>`, or null for any other path. */
export function partnerSlugFromPath(pathname: string): string | null {
  const parts = normalizePath(pathname).split('/').filter(Boolean);
  if (parts.length !== 2 || parts[0] !== 'p') return null;
  return PARTNER_SLUG.test(parts[1]) ? parts[1] : null;
}

/** `/partners` is the page you send to spokespeople and businesses. */
export function sitePage(path: string): SitePage {
  if (normalizePath(path) === '/partners') return 'partner-signup';
  if (partnerSlugFromPath(path)) return 'partner';
  if (path === '/privacy') return 'privacy';
  if (path === '/terms') return 'terms';
  if (path === '/book') return 'book';
  if (path === '/bill') return 'bill';
  if (path === '/usage') return 'usage';
  if (isHubPath(path)) return 'dashboard';
  if (isRoomPath(path)) return 'room';
  if (path === '/homeowner' || path === '/portal' || path === '/referrals') return 'homeowner';
  return 'marketing';
}

/**
 * Public pages get the booking chat bubble. The Referral Hub is the exception:
 * the bubble stays off /dashboard, including the signed-in dashboard and its sign-in screen.
 */
export function showMarketingAssistant(page: SitePage): boolean {
  // The partner sign-up page is its own form; the chat bubble stays off it.
  return page !== 'dashboard' && page !== 'room' && page !== 'bill' && page !== 'usage' && page !== 'partner-signup';
}

/** Accent for the chat bubble. The journey, booking, legal, and portal pages use Power Genie orange. */
export function assistantBrandFromView(view: MarketingView): 'power-genie' | BrandPageId {
  return view === 'journey' ? 'power-genie' : view;
}

/**
 * Homepage and brand pages render the footer inside the marketing layout
 * (the homepage needs extra padding under the fixed quote button).
 * Every other route gets the shared footer from the router.
 */
export function showRouterLegalFooter(path: string): boolean {
  const normalized = normalizePath(path);
  if (normalized === '/') return false;
  if (brandPageFromPath(normalized)) return false;
  if (isRoomPath(normalized)) return false;
  // /bill is a bare intake link; it carries its own two-line legal footer.
  if (normalized === '/bill') return false;
  // A partner page renders the full site including its own footer.
  if (partnerSlugFromPath(normalized)) return false;
  return true;
}
