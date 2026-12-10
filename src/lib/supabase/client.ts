import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { getPublicSupabaseConfig } from "./public-env";

export type AppSupabaseClient = SupabaseClient<Database>;

let instance: AppSupabaseClient | null | undefined;

/**
 * Le client Supabase du navigateur, unique, ou `null` quand le build ne connaît aucun projet :
 * l'application reste alors entièrement locale, sans erreur (docs/adr/0075).
 *
 * La session est gardée par supabase-js dans le stockage du navigateur. Le mode `implicit` est écrit
 * même s'il est le défaut : c'est lui qui laisse un lien de connexion ouvrir la session dans un autre
 * navigateur que celui de la demande, ce que le mode PKCE interdirait (docs/adr/0077).
 */
export function getSupabaseClient(): AppSupabaseClient | null {
  if (instance !== undefined) return instance;
  const config = getPublicSupabaseConfig();
  instance = config
    ? createClient<Database>(config.url, config.publishableKey, {
        auth: {
          flowType: "implicit",
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;
  return instance;
}
