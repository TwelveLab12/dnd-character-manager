import { getSupabaseClient } from "@/lib/supabase/client";
import type { AuthService } from "./auth-service";
import { readLinkResult, SupabaseAuthService } from "./supabase-auth-service";

export * from "./auth-service";

/** Page où le lien reçu par e-mail ramène : son adresse est autorisée dans Supabase. */
export const ACCOUNT_PATH = "/account";

let instance: AuthService | null | undefined;

/**
 * Le service d'authentification, ou `null` quand le build ne connaît aucun projet Supabase
 * (l'application reste locale). Navigateur seulement.
 */
export function getAuthService(): AuthService | null {
  if (instance !== undefined) return instance;
  // Lu avant de créer le client : il traite l'adresse du lien, puis l'efface. Tout autre usage du
  // client (la synchronisation) passe donc après le premier appel de getAuthService.
  const linkResult = readLinkResult(window.location);
  const client = getSupabaseClient();
  instance = client
    ? new SupabaseAuthService(client, () => `${window.location.origin}${ACCOUNT_PATH}`, linkResult)
    : null;
  return instance;
}
