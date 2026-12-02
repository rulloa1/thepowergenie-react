/**
 * Approximate visitor location from Vercel's edge headers (no lookup service, nothing stored).
 * Used only to personalize copy such as "Could solar fit your Houston home?".
 */
export function GET(request: Request): Response {
  const header = (name: string) => {
    const value = request.headers.get(name);
    if (!value) return '';
    try {
      return decodeURIComponent(value).slice(0, 80);
    } catch {
      return value.slice(0, 80);
    }
  };
  const body = {
    city: header('x-vercel-ip-city'),
    region: header('x-vercel-ip-country-region'),
    country: header('x-vercel-ip-country'),
  };
  return new Response(JSON.stringify(body), {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'private, no-store',
    },
  });
}
