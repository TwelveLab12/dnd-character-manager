"use client";

import { useState } from "react";
import { useAccountSync } from "@/repositories/repository-provider";
import { advanceAnnouncer, INITIAL_ANNOUNCER, syncIndicator } from "./sync-indicator";

/**
 * Annonce aux lecteurs d'écran, sur toutes les pages, un échec, une coupure ou un rétablissement de
 * la synchronisation (#244, WCAG 4.1.3). Les deux régions sont toujours rendues : une région
 * insérée avec son texte n'est pas toujours lue.
 */
export function SyncAnnouncer() {
  const { state } = useAccountSync();
  const status = syncIndicator(state)?.status ?? null;
  const [announcer, setAnnouncer] = useState(INITIAL_ANNOUNCER);
  // Suivre l'état pendant le rendu, sans effet : chaque changement est vu une fois.
  if (status !== announcer.status) setAnnouncer(advanceAnnouncer(announcer, status));

  const { announcement } = announcer;
  // Une espace insécable une fois sur deux : le même texte, annoncé de nouveau, change quand même.
  const text = announcement ? `${announcement.text}${announcement.count % 2 ? "" : " "}` : "";
  return (
    <div className="sr-only">
      <p role="status">{announcement && !announcement.urgent ? text : ""}</p>
      <p role="alert">{announcement?.urgent ? text : ""}</p>
    </div>
  );
}
