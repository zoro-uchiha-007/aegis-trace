import { SupabaseClient } from '@supabase/supabase-js';

/**
 * Browser-side Supabase client intentionally disabled so no JWT/API key is ever
 * bundled into `_next/static/chunks/*`.
 * All Supabase auth & database operations run strictly through server-side API routes
 * (`/api/auth` and `/api/cases`).
 */
export function getSupabaseClient(): SupabaseClient | null {
  return null;
}
