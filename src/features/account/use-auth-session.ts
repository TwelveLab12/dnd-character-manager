"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getAuthService, type AuthService, type AuthSession } from "@/lib/auth";

export type SessionState =
  { status: "loading" } | { status: "signed-out" } | { status: "signed-in"; session: AuthSession };

const noSubscription = () => () => {};

/**
 * Le service d'authentification, résolu dans le navigateur seulement : la page est aussi rendue au
 * build, où il n'existe pas (`undefined`, comme pendant l'hydratation). `null` : aucun projet
 * Supabase dans ce build. Les tests passent leur propre service.
 */
export function useAuthService(injected?: AuthService | null): AuthService | null | undefined {
  const resolved = useSyncExternalStore(noSubscription, getAuthService, () => undefined);
  return injected !== undefined ? injected : resolved;
}

function toState(session: AuthSession | null): SessionState {
  return session ? { status: "signed-in", session } : { status: "signed-out" };
}

/** La session de l'appareil, tenue à jour à chaque connexion ou déconnexion. */
export function useAuthSession(auth: AuthService | null | undefined): SessionState {
  const [state, setState] = useState<SessionState>({ status: "loading" });

  useEffect(() => {
    if (!auth) return;
    let active = true;
    const stop = auth.onChange((session) => {
      if (active) setState(toState(session));
    });
    // Une session déjà arrivée par onChange l'emporte sur cette première lecture.
    auth.getSession().then(
      (session) => {
        if (active)
          setState((current) => (current.status === "loading" ? toState(session) : current));
      },
      () => {
        if (active)
          setState((current) =>
            current.status === "loading" ? { status: "signed-out" } : current,
          );
      },
    );
    return () => {
      active = false;
      stop();
    };
  }, [auth]);

  return state;
}
