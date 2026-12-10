"use client";

import { LogOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/ui/page-title";
import { SectionTitle } from "@/components/ui/section-title";
import type { AuthService, AuthSession } from "@/lib/auth";
import { BackLink } from "@/features/shared/back-link";
import { FullscreenToggle } from "@/features/shared/fullscreen-toggle";
import { authErrorMessage } from "./auth-error-message";
import { SignInForm } from "./sign-in-form";
import { useAuthService, useAuthSession, type SessionState } from "./use-auth-session";

function SignedIn({ auth, session }: { auth: AuthService; session: AuthSession }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signOut() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      // La session fermée arrive par onChange : la page repasse au formulaire.
      await auth.signOut();
    } catch (cause) {
      setError(authErrorMessage(cause));
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4">
      <p>
        Vous êtes connecté avec l&rsquo;adresse{" "}
        <strong className="font-semibold wrap-anywhere">{session.user.email ?? "inconnue"}</strong>.
      </p>
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        onClick={() => void signOut()}
        aria-disabled={pending}
      >
        <LogOut aria-hidden />
        Se déconnecter
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function sectionTitle(state: SessionState): string {
  return state.status === "signed-in" ? "Connecté" : "Se connecter";
}

/**
 * Page « Compte » (docs/adr/0077) : connexion par code reçu par e-mail, et déconnexion. Elle
 * n'existe que si le build connaît un projet Supabase (`src/app/account/page.tsx`).
 */
export function AccountPage({ auth: injected }: { auth?: AuthService | null }) {
  const auth = useAuthService(injected);
  const state = useAuthSession(auth);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previous = useRef(state.status);

  // Connexion ou déconnexion depuis cette page : le contenu change, le focus va à son titre pour
  // ne pas se perdre avec le bouton qui disparaît.
  useEffect(() => {
    const from = previous.current;
    previous.current = state.status;
    if (from !== "loading" && from !== state.status) headingRef.current?.focus();
  }, [state.status]);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex items-start justify-between gap-3">
        <div>
          <BackLink className="mb-2" />
          <PageTitle>Compte</PageTitle>
        </div>
        <FullscreenToggle />
      </div>

      <p className="text-sm text-muted-foreground">
        Un compte retrouve vos personnages sur tous vos appareils. Il est facultatif : sans compte,
        ils restent sur cet appareil. Les comptes sont ouverts sur invitation.
      </p>

      {auth === null ? (
        <p>Le compte n&rsquo;est pas disponible sur cette version de l&rsquo;application.</p>
      ) : !auth || state.status === "loading" ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : (
        <section aria-labelledby="compte-etat" className="grid gap-4">
          <SectionTitle id="compte-etat" ref={headingRef} tabIndex={-1}>
            {sectionTitle(state)}
          </SectionTitle>
          {state.status === "signed-in" ? (
            <SignedIn auth={auth} session={state.session} />
          ) : (
            <SignInForm auth={auth} />
          )}
        </section>
      )}
    </div>
  );
}
