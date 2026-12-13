import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Button, Notice, Spinner, inputClass } from './ui';
import { formatDateTime } from './time';

interface PartnerRow {
  slug: string;
  display_name: string;
  business_name: string | null;
  promo_code: string | null;
  created_at: string;
}

/** The partner's live page, on the same site as this dashboard. */
function pageLink(slug: string): string {
  return `${window.location.origin}/p/${slug}`;
}

/** Same public QR generator the sign-up email uses. */
function qrImage(link: string): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=16&data=${encodeURIComponent(link)}`;
}

/** Copies a value and says so for two seconds. */
function CopyButton({ value, text }: { value: string; text: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState('done');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 2000);
  };
  return (
    <Button variant="ghost" onClick={copy}>
      {state === 'done' ? <Check className="h-4 w-4 text-hub-success-ink" /> : <Copy className="h-4 w-4" />}
      {state === 'done' ? 'Copied' : state === 'failed' ? 'Copy failed' : text}
    </Button>
  );
}

/** Fetches the partner's private dashboard link from the server, then copies it. */
function DashboardLinkButton({ slug }: { slug: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const copy = async () => {
    setState('busy');
    try {
      const { data } = await supabase!.auth.getSession();
      const response = await fetch('/api/partner-portal', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` },
        body: JSON.stringify({ action: 'owner-link', slug }),
      });
      const body = (await response.json().catch(() => ({}))) as { url?: string };
      if (!response.ok || !body.url) throw new Error('link');
      await navigator.clipboard.writeText(body.url);
      setState('done');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 2500);
  };
  return (
    <Button variant="ghost" onClick={copy} disabled={state === 'busy'} title="Copies the partner's private sign-in link. Send it only to them.">
      {state === 'done' ? <Check className="h-4 w-4 text-hub-success-ink" /> : <KeyRound className="h-4 w-4" />}
      {state === 'done' ? 'Copied' : state === 'failed' ? 'Copy failed' : state === 'busy' ? 'Copying…' : 'Copy dashboard link'}
    </Button>
  );
}

/**
 * Everyone who signed up at /partners, with their promo code, their page link
 * and their QR code. Read-only: the server creates partner pages, the dashboard
 * only copies the link or the QR code again.
 */
export default function PartnersTab({ sample = false }: { sample?: boolean }) {
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    if (sample || !supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error } = await supabase
      .from('hub_partners')
      .select('slug,display_name,business_name,promo_code,created_at')
      .order('created_at', { ascending: false })
      .limit(500);
    setLoading(false);
    if (error) return setError(`Couldn't load partner pages: ${error.message}`);
    setPartners((data ?? []) as PartnerRow[]);
  }, [sample]);

  useEffect(() => {
    load();
  }, [load]);

  const search = query.trim().toLowerCase();
  const shown = partners.filter((p) =>
    !search
    || p.display_name.toLowerCase().includes(search)
    || (p.business_name || '').toLowerCase().includes(search)
    || (p.promo_code || '').toLowerCase().includes(search)
    || p.slug.includes(search),
  );

  if (sample) {
    return (
      <section aria-label="Partner pages" className="rounded-3xl bg-hub-surface p-4 sm:p-6">
        <h2 className="m-0 text-lg font-bold text-hub-ink">Partner pages</h2>
        <p className="m-0 mt-2 max-w-prose text-[0.95rem] leading-relaxed text-hub-soft">
          The sample desk does not show partner pages. Sign in to see who signed up at <code>/partners</code>,
          with their promo code, their link and their QR code.
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Partner pages" className="rounded-3xl bg-hub-surface p-4 shadow-[0_10px_30px_rgba(10,20,40,0.06)] sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="m-0 text-lg font-bold">Partner pages</h2>
          <p className="m-0 text-[0.86rem] text-hub-soft">
            {partners.length === 1 ? '1 partner has a page.' : `${partners.length} partners have a page.`}
          </p>
        </div>
        <Button variant="ghost" onClick={() => window.open('/partners', '_blank', 'noopener')}>
          Sign-up page
        </Button>
      </div>

      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-hub-soft" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, business or promo code"
          aria-label="Search partner pages"
          className={`${inputClass} pl-10`}
        />
      </div>

      {error && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Notice tone="error">{error}</Notice>
          <Button variant="ghost" onClick={load}>Try again</Button>
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-hub-soft"><Spinner /></div>
      ) : shown.length === 0 ? (
        <div className="mt-4 rounded-2xl border-2 border-dashed border-hub-line px-4 py-12 text-center text-hub-soft">
          {partners.length
            ? 'No partner matches that search.'
            : 'No partner pages yet. Send /partners to a spokesperson, model or business to get the first one.'}
        </div>
      ) : (
        <ul className="m-0 mt-3 list-none divide-y divide-hub-line p-0">
          {shown.map((p) => {
            const link = pageLink(p.slug);
            const qr = qrImage(link);
            return (
              <li key={p.slug} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                <a href={qr} target="_blank" rel="noopener" title="Open the QR code" className="shrink-0 self-start rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hub-focus">
                  <img
                    src={qr}
                    alt={`QR code for ${p.display_name}`}
                    width={72}
                    height={72}
                    loading="lazy"
                    className="block h-[72px] w-[72px] rounded-xl border border-hub-line bg-white p-1"
                  />
                </a>

                <div className="min-w-0 flex-1">
                  <p className="m-0 flex flex-wrap items-center gap-2 font-bold">
                    {p.display_name}
                    {p.promo_code && (
                      <span className="rounded-full border border-[#FFD0AD] bg-[#FFF8F3] px-2 py-0.5 text-[0.72rem] font-extrabold tracking-wide text-[#9A3412]">
                        {p.promo_code}
                      </span>
                    )}
                  </p>
                  <p className="m-0 text-[0.82rem] text-hub-soft">
                    {p.business_name ? `${p.business_name} · ` : ''}Joined {formatDateTime(p.created_at)}
                  </p>
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener"
                    className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[0.86rem] font-semibold text-hub-link underline-offset-2 hover:underline"
                  >
                    <span className="truncate">{link}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </a>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  <CopyButton value={link} text="Copy link" />
                  <CopyButton value={qr} text="Copy QR" />
                  {!sample && <DashboardLinkButton slug={p.slug} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
