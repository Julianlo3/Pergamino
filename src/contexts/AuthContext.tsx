import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Profile } from '../types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  profileError: string | null;
  oauthError: string | null;
  clearOAuthError: () => void;
  signIn: (email: string, password: string) => Promise<string | null>;
  signInWithGoogle: () => Promise<string | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function extractOAuthErrorFromUrl(): string | null {
  if (typeof window === 'undefined') return null;

  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  const errorCode = searchParams.get('error') ?? hashParams.get('error');
  const errorDesc =
    searchParams.get('error_description') ?? hashParams.get('error_description');

  if (!errorCode && !errorDesc) return null;

  const cleanUrl = window.location.pathname;
  window.history.replaceState({}, document.title, cleanUrl);

  const combined = `${errorCode ?? ''} ${errorDesc ?? ''}`.toLowerCase();
  if (
    combined.includes('database error saving new user') ||
    combined.includes('lista blanca') ||
    combined.includes('acceso denegado')
  ) {
    return 'Acceso denegado: este correo de Google no está en la lista blanca. Pide al dueño que lo autorice.';
  }

  return errorDesc || 'No se pudo iniciar sesión con Google.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [oauthError, setOAuthError] = useState<string | null>(() =>
    extractOAuthErrorFromUrl()
  );

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return;
    setProfileError(null);

    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, active, created_at')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      setProfile(null);
      setProfileError(
        'No se pudo cargar tu perfil. Verifica que las migraciones SQL ya se ejecutaron en Supabase.'
      );
      return;
    }

    if (!data) {
      setProfile(null);
      setProfileError(
        'Tu usuario no tiene un perfil autorizado en la lista blanca.'
      );
      return;
    }

    setProfile(data as Profile);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let activeMount = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!activeMount) return;
      setSession(data.session);
      if (data.session?.user) {
        await loadProfile(data.session.user.id);
      }
      if (activeMount) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
        if (nextSession?.user) {
          setOAuthError(null);
          void loadProfile(nextSession.user.id);
        } else {
          setProfile(null);
          setProfileError(null);
        }
      }
    );

    return () => {
      activeMount = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) {
      return 'Supabase no está configurado en el entorno.';
    }

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      if (error.message.toLowerCase().includes('invalid login credentials')) {
        return 'Correo o contraseña incorrectos.';
      }
      return error.message;
    }

    return null;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) {
      return 'Supabase no está configurado en el entorno.';
    }

    setOAuthError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });

    if (error) {
      return error.message;
    }

    return null;
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await loadProfile(session.user.id);
    }
  }, [session, loadProfile]);

  const clearOAuthError = useCallback(() => setOAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        profileError,
        oauthError,
        clearOAuthError,
        signIn,
        signInWithGoogle,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}
