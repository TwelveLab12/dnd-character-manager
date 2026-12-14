"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { countOf } from "@/features/shared/document-labels";
import type { SyncResult } from "@/lib/sync/sync";
import type { SyncState } from "@/lib/sync/sync-controller";
import { WAITING } from "./pending";
import { SyncIcon } from "./sync-icon";
import {
  announcementText,
  indicatorOfSync,
  type SkippedDocuments,
  type SyncIndicator,
  type SyncIndicatorStatus,
} from "./sync-indicator";

function statusSentence(indicator: SyncIndicator): string {
  switch (indicator.status) {
    case "synced":
      return "Vos personnages et vos sorts sont synchronisés avec ce compte.";
    case "skipped":
      return "Tout est synchronisé avec ce compte, sauf les éléments ci-dessous.";
    case "syncing":
    case "consent":
      return "Synchronisation en cours…";
    case "offline":
      return "Hors ligne : vos modifications restent sur cet appareil et partiront au retour du réseau.";
    case "error":
      return `La synchronisation a échoué : ${indicator.message}${
        indicator.retrying ? " Nouvel essai automatique." : ""
      }`;
  }
}

/**
 * Les documents d'une sorte écartés par la dernière passe, et ce qu'ils deviennent. « Personnage » et
 * « sort » s'accordent au masculin.
 */
function skippedSentences({ kind, invalid, rejected }: SkippedDocuments) {
  const sentences: string[] = [];
  if (invalid > 0) {
    sentences.push(
      `${countOf(kind, invalid)} du compte ${invalid === 1 ? "ne se lit" : "ne se lisent"} pas avec cette version de l'application : ${invalid === 1 ? "il reste" : "ils restent"} sur le compte.`,
    );
  }
  if (rejected > 0) {
    sentences.push(
      `${countOf(kind, rejected)} de cet appareil ${rejected === 1 ? "est refusé" : "sont refusés"} par le serveur, sans doute parce qu'${rejected === 1 ? "il dépasse" : "ils dépassent"} 1 Mo : ${rejected === 1 ? "il reste" : "ils restent"} sur cet appareil.`,
    );
  }
  return sentences;
}

const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short" });

function sameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString();
}

/** Après un échec, « complète » : une partie a pu passer depuis (les personnages, sans les sorts). */
function LastSync({ at, now, failed }: { at: Date; now: Date; failed: boolean }) {
  const when = sameDay(at, now)
    ? `aujourd'hui à ${TIME.format(at)}`
    : `le ${DATE.format(at)} à ${TIME.format(at)}`;
  return (
    <p className="text-sm text-muted-foreground">
      {failed ? "Dernière synchronisation complète" : "Dernière synchronisation"} :{" "}
      <time dateTime={at.toISOString()}>{when}</time>.
    </p>
  );
}

/** Ce qu'annonce la fin d'une passe demandée, quand l'annonce générale n'a rien dit. */
function manualOutcome(indicator: SyncIndicator): string {
  switch (indicator.status) {
    case "synced":
      return "Synchronisation terminée.";
    case "skipped":
      return "Synchronisation terminée, sauf pour certains éléments.";
    default:
      return statusSentence(indicator);
  }
}

type Manual = { phase: "idle" } | { phase: "requested" | "running"; before: SyncIndicatorStatus };

/**
 * L'état de la synchronisation sur la page Compte (#244) : où elle en est, quand elle a réussi pour
 * la dernière fois, ce qu'elle a écarté, et « Synchroniser maintenant ». Les échecs et les coupures
 * s'annoncent sur toutes les pages (`SyncAnnouncer`) : cette section n'est pas une région live.
 */
export function SyncDetails({
  sync,
  onSyncNow,
  now = new Date(),
}: {
  sync: SyncState<SyncResult>;
  onSyncNow: () => void;
  now?: Date;
}) {
  const indicator = indicatorOfSync(sync);
  const busy = indicator.status === "syncing" || indicator.status === "offline";
  // Une passe demandée annonce toujours sa fin (RGAA 7.5) : sinon, un échec répété ou des
  // documents toujours écartés ne diraient rien à qui vient d'appuyer.
  const [manual, setManual] = useState<Manual>({ phase: "idle" });
  const [outcome, setOutcome] = useState<{ text: string; count: number } | null>(null);
  if (manual.phase === "requested" && indicator.status === "syncing") {
    setManual({ ...manual, phase: "running" });
  }
  if (manual.phase === "running" && indicator.status !== "syncing") {
    setManual({ phase: "idle" });
    // Un changement d'état s'annonce déjà sur toutes les pages : ne pas le dire deux fois.
    if (!announcementText(manual.before, indicator.status, { onAccountPage: true })) {
      setOutcome({ text: manualOutcome(indicator), count: (outcome?.count ?? 0) + 1 });
    }
  }

  function syncNow() {
    if (busy) return;
    setManual({ phase: "requested", before: indicator.status });
    onSyncNow();
  }

  return (
    <section aria-labelledby="synchronisation" className="grid gap-3 rounded-md border p-4">
      <h3 id="synchronisation" className="font-semibold">
        Synchronisation
      </h3>
      <p className="flex items-start gap-2">
        <SyncIcon status={indicator.status} className="mt-0.5 size-4 shrink-0" />
        <span>{statusSentence(indicator)}</span>
      </p>
      {indicator.status === "skipped" && (
        <ul className="grid list-disc gap-1 pl-10 text-sm">
          {indicator.documents.flatMap(skippedSentences).map((sentence) => (
            <li key={sentence}>{sentence}</li>
          ))}
        </ul>
      )}
      {sync.lastSyncedAt && (
        <LastSync at={sync.lastSyncedAt} now={now} failed={indicator.status === "error"} />
      )}
      <Button
        type="button"
        variant="outline"
        className={`w-fit ${WAITING}`}
        aria-disabled={busy}
        onClick={syncNow}
      >
        <RefreshCw aria-hidden />
        Synchroniser maintenant
      </Button>
      <p role="status" className="sr-only">
        {outcome ? `${outcome.text}${outcome.count % 2 ? "" : "\u00a0"}` : ""}
      </p>
    </section>
  );
}
