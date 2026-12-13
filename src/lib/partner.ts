import { useEffect, useState } from 'react';

/** Display name for a partner page, from GET /api/partner. Null while loading or when the slug is unknown. */
export function usePartnerName(slug: string | null): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    fetch(`/api/partner?slug=${encodeURIComponent(slug)}`, { signal: controller.signal })
      .then(response => (response.ok ? response.json() : null))
      .then((data: { displayName?: unknown } | null) => {
        if (data && typeof data.displayName === 'string' && data.displayName.trim()) setName(data.displayName.trim());
      })
      .catch(() => { /* unknown partner or offline: the page still works, without the presenter line */ });
    return () => controller.abort();
  }, [slug]);
  return name;
}
