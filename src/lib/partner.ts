import { useEffect, useState } from 'react';
import type { PartnerPublic } from '../../shared/partner';

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** The partner shown on a /p/<slug> page, from GET /api/partner. Null while loading or when the slug is unknown. */
export function usePartner(slug: string | null): PartnerPublic | null {
  const [partner, setPartner] = useState<PartnerPublic | null>(null);
  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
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
      .catch(() => { /* unknown partner or offline: the page still works, without the presenter line */ });
    return () => controller.abort();
  }, [slug]);
  return partner;
}
