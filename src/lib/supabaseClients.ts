import { createClient, type SupabaseClient } from '@supabase/supabase-js';

type EnvRecord = Record<string, string | undefined>;

function readViteEnv(): EnvRecord {
  try {
    const meta = import.meta as ImportMeta & { env?: EnvRecord };
    return meta.env ?? {};
  } catch {
    return {};
  }
}

function isConfiguredEnvValue(value: string | undefined): value is string {
  if (!value) {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith('YOUR_') || trimmed.includes('your-project.supabase.co')) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isConfiguredAnonKey(value: string | undefined): value is string {
  if (!value) {
    return false;
  }
  const trimmed = value.trim();
  return Boolean(trimmed && !trimmed.startsWith('YOUR_'));
}

function createAuthSupabaseClient(
  url: string | undefined,
  anonKey: string | undefined
): SupabaseClient | null {
  if (!isConfiguredEnvValue(url) || !isConfiguredAnonKey(anonKey)) {
    return null;
  }

  try {
    return createClient(url, anonKey, {
      auth: {
        storageKey: 'nocty-auth-session',
        persistSession: typeof window !== 'undefined',
        autoRefreshToken: typeof window !== 'undefined',
        detectSessionInUrl: typeof window !== 'undefined',
      },
    });
  } catch {
    return null;
  }
}

// Cross-Project Pattern matching NOCTY Android:
// Client B (Twin Rooms & DM) operates without Auth/session persistence;
// user.id from Client A is passed explicitly as plain text columns (host_id, user_id, sender_id).
function createTwinSupabaseClient(
  url: string | undefined,
  anonKey: string | undefined
): SupabaseClient | null {
  if (!isConfiguredEnvValue(url) || !isConfiguredAnonKey(anonKey)) {
    return null;
  }

  try {
    return createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  } catch {
    return null;
  }
}

const env = readViteEnv();

export const authSupabase: SupabaseClient | null = createAuthSupabaseClient(
  env.VITE_SUPABASE_AUTH_URL,
  env.VITE_SUPABASE_AUTH_ANON_KEY
);

export const twinSupabase: SupabaseClient | null = createTwinSupabaseClient(
  env.VITE_SUPABASE_TWIN_URL,
  env.VITE_SUPABASE_TWIN_ANON_KEY
);

export interface SupabaseClientsStatus {
  authConfigured: boolean;
  twinConfigured: boolean;
}

export function getSupabaseClientsStatus(): SupabaseClientsStatus {
  return {
    authConfigured: authSupabase !== null,
    twinConfigured: twinSupabase !== null,
  };
}
