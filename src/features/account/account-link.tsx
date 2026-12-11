"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useAccountSync } from "@/repositories/repository-provider";
import { SyncIcon } from "./sync-icon";
import { INDICATOR_LABELS, syncIndicator } from "./sync-indicator";

/**
 * « Compte » sur l'accueil, avec l'état de la synchronisation d'un compte connecté (#244). L'état
 * s'ajoute au nom du lien, comme « (non lues) » sur « Nouveautés ».
 */
export function AccountLink() {
  const { state } = useAccountSync();
  const indicator = syncIndicator(state);
  return (
    <Button variant="outline" asChild>
      <Link href="/account">
        <UserRound />
        Compte
        {indicator && (
          <>
            <SyncIcon status={indicator.status} />
            {/* L'espace hors du texte masqué : certains calculs du nom l'y retirent. */}{" "}
            <span className="sr-only">({INDICATOR_LABELS[indicator.status]})</span>
          </>
        )}
      </Link>
    </Button>
  );
}
