/** The browser's Supabase keys. Kept apart from ./supabase so a page can check them without loading the client. */
export const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
export const supabaseKey = (
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)
)?.trim() || '';

/** False until the site has its Supabase keys, so online booking can't load yet. */
export const supabaseConfigured = Boolean(supabaseUrl && supabaseKey);
