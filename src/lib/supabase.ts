import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

const hasPlaceholderValue = (value: string) =>
  !value ||
  value.includes('tu-proyecto') ||
  value.includes('tu-anon-public-key');

export const isSupabaseConfigured =
  !hasPlaceholderValue(supabaseUrl) &&
  !hasPlaceholderValue(supabaseAnonKey) &&
  supabaseUrl.startsWith('https://');

/**
 * Cliente único de Supabase para toda la app.
 * Solo usa la URL pública y la clave anon (nunca service_role).
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export interface ConnectionCheckResult {
  ok: boolean;
  message: string;
}

/**
 * Verifica conectividad básica contra el endpoint de Auth de Supabase.
 */
export async function checkSupabaseConnection(): Promise<ConnectionCheckResult> {
  if (!supabase) {
    return {
      ok: false,
      message: 'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.',
    };
  }

  try {
    const { error } = await supabase.auth.getSession();
    if (error) {
      return {
        ok: false,
        message: `Supabase respondió con error: ${error.message}`,
      };
    }
    return {
      ok: true,
      message: 'Conexión exitosa con Supabase.',
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Error de red';
    return {
      ok: false,
      message: `No se pudo conectar con Supabase (${detail}).`,
    };
  }
}
