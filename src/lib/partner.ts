import { useEffect, useState } from 'react';
import type { PartnerPublic } from '../../shared/partner';

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * The partner shown on a /p/<slug> page, from GET /api/partner.
 * `loaded` turns true once the lookup settles: the partner is null for an unknown
 * slug or a failed request, so the page can still show a generic banner.
 */
export function usePartner(slug: string | null): { partner: PartnerPublic | null; loaded: boolean } {
  const [partner, setPartner] = useState<PartnerPublic | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!slug) {
      setLoaded(true);
      return;
    }
    const controller = new AbortController();
    setLoaded(false);
    fetch(`/api/partner?slug=${encodeURIComponent(slug)}`, { signal: controller.signal })
      .then(response => (response.ok ? response.json() : null))
      .then((data: Record<string, unknown> | null) => {
        const displayName = textOrNull(data?.displayName);
        if (!displayName) return;
        setPartner({
          slug,
          displayName,
          businessName: textOrNull(data?.businessName),
          promoCode: textOrNull(data?.promoCode),
        });
      })
      .catch(() => { /* unknown partner or offline: the page still works, without the presenter line */ })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });
    return () => controller.abort();
  }, [slug]);
  return { partner, loaded };
}
