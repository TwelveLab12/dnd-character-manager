import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccountPage } from "@/features/account/account-page";
import { PageMain } from "@/features/shared/main-landmark";
import { isSupabaseConfigured } from "@/lib/supabase/public-env";

export const metadata: Metadata = { title: "Compte" };

export default function Account() {
  // Sans projet Supabase dans ce build (aperçus Vercel, production avant sa configuration), le
  // compte n'existe pas : la page répond 404, et l'accueil n'y mène pas (docs/adr/0077).
  if (!isSupabaseConfigured()) notFound();
  return (
    <PageMain>
      <AccountPage />
    </PageMain>
  );
}
