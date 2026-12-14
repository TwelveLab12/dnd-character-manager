"use client";

import { LogOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/ui/page-title";
import { SectionTitle } from "@/components/ui/section-title";
import type { AuthService, AuthUser } from "@/lib/auth";
import type { AccountState } from "@/lib/sync/account-sync";
import type { SyncResult } from "@/lib/sync/sync";
import type { SyncState } from "@/lib/sync/sync-controller";
import { useAccountSync } from "@/repositories/repository-provider";
import { BackLink } from "@/features/shared/back-link";
import { contentOf } from "@/features/shared/document-labels";
import { FullscreenToggle } from "@/features/shared/fullscreen-toggle";
import { authErrorMessage } from "./auth-error-message";
import { ConsentPrompt } from "./consent-prompt";
import { PendingIcon, WAITING } from "./pending";
import { SignInForm } from "./sign-in-form";
import { SyncDetails } from "./sync-details";
import { useAuthService, useAuthSession, type SessionState } from "./use-auth-session";

function SignedIn({
  user,
  sync,
  onSyncNow,
  onSignOut,
}: {
  user: AuthUser;
  /** Absente sans le module de synchronisation (build sans projet, tests de la page seule). */
  sync?: SyncState<SyncResult>;
  onSyncNow: () => void;
  onSignOut: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signOut() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      // La session fermée arrive par onChange : la page repasse au formulaire.
      await onSignOut();
    } catch (cause) {
      setError(authErrorMessage(cause));
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4">
      <p>
        Vous êtes connecté avec l&rsquo;adresse{" "}
        <strong className="font-semibold wrap-anywhere">{user.email ?? "inconnue"}</strong>.
      </p>
      {sync && <SyncDetails sync={sync} onSyncNow={onSyncNow} />}
      <Button
        type="button"
        variant="outline"
        className={`w-fit ${WAITING}`}
        onClick={() => void signOut()}
        aria-disabled={pending}
      >
        {pending ? <PendingIcon visible /> : <LogOut aria-hidden />}
        Se déconnecter
      </Button>
      {/* Toujours rendue : la région existe déjà quand l'attente commence (RGAA 7.5). */}
      <p role="status" className="sr-only">
        {pending ? "Déconnexion…" : ""}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

type View =
  | { status: "loading" }
  | { status: "signed-out" }
  | Extract<AccountState, { status: "consent" }>
  | { status: "signed-in"; user: AuthUser; sync?: SyncState<SyncResult> };

/**
 * Ce que la page montre. Avec le module de synchronisation, son état fait foi : il sait si l'accord
 * est attendu (#242). Sans lui (build sans projet, module pas chargé, tests de la page seule), la
 * session suffit.
 */
function viewOf(account: AccountState, session: SessionState): View {
  switch (account.status) {
    case "unavailable":
      return session.status === "signed-in"
        ? { status: "signed-in", user: session.session.user }
        : session;
    case "loading":
    case "signed-out":
    case "consent":
      return account;
    case "signed-in":
      return account;
  }
}

/** Le titre de la section ; pour l'accord, le même verbe que le bouton de `ConsentPrompt`. */
function sectionTitle(view: Exclude<View, { status: "loading" }>): string {
  switch (view.status) {
    case "signed-out":
      return "Se connecter";
    case "consent":
      return contentOf(view.localCounts) === null
        ? "Synchroniser cet appareil ?"
        : "Réunir cet appareil et votre compte ?";
    case "signed-in":
      return "Connecté";
  }
}

/**
 * Page « Compte » (docs/adr/0077) : connexion par code reçu par e-mail, et déconnexion. Elle
 * n'existe que si le build connaît un projet Supabase (`src/app/account/page.tsx`).
 */
export function AccountPage({ auth: injected }: { auth?: AuthService | null }) {
  const auth = useAuthService(injected);
  const session = useAuthSession(auth);
  const { state: accountState, account } = useAccountSync();
  const view = viewOf(accountState, session);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previous = useRef(view.status);

  // Connexion, accord ou déconnexion depuis cette page : le contenu change, le focus va à son titre
  // pour ne pas se perdre avec le bouton qui disparaît.
  useEffect(() => {
    const from = previous.current;
    previous.current = view.status;
    if (from !== "loading" && from !== view.status) headingRef.current?.focus();
  }, [view.status]);

  // La synchronisation s'arrête avant la déconnexion quand elle tourne.
  const signOut = account ? account.signOut : () => auth?.signOut() ?? Promise.resolve();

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
        Un compte retrouve vos personnages et vos sorts sur tous vos appareils. Il est facultatif :
        sans compte, ils restent sur cet appareil. Les comptes sont ouverts sur invitation.
      </p>

      {auth === null ? (
        <p>Le compte n&rsquo;est pas disponible sur cette version de l&rsquo;application.</p>
      ) : !auth || view.status === "loading" ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : (
        <section aria-labelledby="compte-etat" className="grid gap-4">
          <SectionTitle id="compte-etat" ref={headingRef} tabIndex={-1}>
            {sectionTitle(view)}
          </SectionTitle>
          {view.status === "signed-in" ? (
            <SignedIn
              user={view.user}
              sync={view.sync}
              onSyncNow={account ? account.syncNow : () => {}}
              onSignOut={signOut}
            />
          ) : view.status === "consent" && account ? (
            <ConsentPrompt
              user={view.user}
              localCounts={view.localCounts}
              deletedCounts={view.deletedCounts}
              unreadable={view.unreadable}
              alreadySyncing={view.alreadySyncing}
              otherAccount={view.otherAccount}
              onSend={account.grantConsent}
              onDecline={account.signOut}
            />
          ) : (
            <SignInForm auth={auth} />
          )}
        </section>
      )}
    </div>
  );
}
