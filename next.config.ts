import type { NextConfig } from "next";
import { getPublicSupabaseConfig } from "./src/lib/supabase/public-env";

// Une configuration Supabase incomplète (une seule des deux variables, URL invalide) arrête le
// build, `next dev` et `next start` : sinon l'application partirait sans compte, en silence.
// Aucune des deux reste valide : l'application est alors entièrement locale (docs/adr/0077).
getPublicSupabaseConfig();

const nextConfig: NextConfig = {
  env: {
    // Version du service worker hors ligne (`/sw.js?v=…`, voir docs/adr/0045) : un identifiant par
    // déploiement, pour que chaque build reparte de caches neufs.
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA ?? Date.now().toString(36),
  },
};

export default nextConfig;
