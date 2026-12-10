// Configuration publique de Supabase : l'URL du projet et sa clé publique (`sb_publishable_…`),
// protégée par la sécurité par ligne. Une clé secrète n'apparaît jamais ici (.env.example).
//
// Sans configuration, l'application reste entièrement locale (docs/adr/0075) : pas de client, ni
// page compte ni lien vers elle (docs/adr/0077). Ce module n'importe pas supabase-js : l'accueil
// peut savoir si le compte existe sans embarquer le client dans son bundle.

export interface PublicSupabaseConfig {
  url: string;
  publishableKey: string;
}

/**
 * Lit la configuration, ou `null` si aucune des deux valeurs n'est renseignée. Une seule des deux,
 * ou une URL invalide, est une erreur de configuration : `next.config.ts` l'appelle pour arrêter le
 * build plutôt que de livrer en silence une application sans compte.
 */
export function parsePublicSupabaseConfig(
  url: string | undefined,
  publishableKey: string | undefined,
): PublicSupabaseConfig | null {
  if (!url && !publishableKey) return null;
  if (!url || !publishableKey) {
    const missing = url ? "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" : "NEXT_PUBLIC_SUPABASE_URL";
    throw new Error(
      `Configuration Supabase incomplète : ${missing} manque. Renseigner les deux variables, ou aucune pour une application sans compte (voir .env.example).`,
    );
  }
  let protocol = "";
  try {
    protocol = new URL(url).protocol;
  } catch {
    // Laissé vide : traité comme une URL invalide juste après.
  }
  if (protocol !== "https:" && protocol !== "http:") {
    throw new Error(`URL Supabase invalide : « ${url} » (attendu : http(s)://…).`);
  }
  return { url, publishableKey };
}

/**
 * La configuration de ce build. Next ne remplace au build que les noms complets
 * `process.env.NEXT_PUBLIC_…` : ne pas lire ces variables autrement.
 */
export function getPublicSupabaseConfig(): PublicSupabaseConfig | null {
  return parsePublicSupabaseConfig(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

/** Vrai quand ce build connaît un projet Supabase : le compte est alors proposé. */
export function isSupabaseConfigured(): boolean {
  return getPublicSupabaseConfig() !== null;
}
