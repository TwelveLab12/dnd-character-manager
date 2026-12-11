"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { SyncResult } from "@/lib/sync/sync";
import type { SyncState } from "@/lib/sync/sync-controller";
import { WAITING } from "./pending";
import { SyncIcon } from "./sync-icon";
import { indicatorOfSync, type SyncIndicator } from "./sync-indicator";

const someCharacters = (count: number) => (count === 1 ? "Un personnage" : `${count} personnages`);

function statusSentence(indicator: SyncIndicator): string {
  switch (indicator.status) {
    case "synced":
      return "Vos personnages sont synchronisés avec ce compte.";
    case "skipped":
      return "Vos autres personnages sont synchronisés avec ce compte.";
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

/** Les personnages écartés par la dernière passe, et ce qu'ils deviennent. */
function skippedSentences({ invalid, rejected }: { invalid: number; rejected: number }) {
  const sentences: string[] = [];
  if (invalid > 0) {
    sentences.push(
      `${someCharacters(invalid)} du compte ${invalid === 1 ? "ne se lit" : "ne se lisent"} pas avec cette version de l'application : ${invalid === 1 ? "il reste" : "ils restent"} sur le compte.`,
    );
  }
  if (rejected > 0) {
    sentences.push(
      `${someCharacters(rejected)} de cet appareil ${rejected === 1 ? "est refusé" : "sont refusés"} par le serveur, sans doute parce qu'${rejected === 1 ? "il dépasse" : "ils dépassent"} 1 Mo : ${rejected === 1 ? "il reste" : "ils restent"} sur cet appareil.`,
    );
  }
  return sentences;
}

const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short" });

function sameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString();
}

function LastSync({ at, now }: { at: Date; now: Date }) {
  const when = sameDay(at, now)
    ? `aujourd'hui à ${TIME.format(at)}`
    : `le ${DATE.format(at)} à ${TIME.format(at)}`;
  return (
    <p className="text-sm text-muted-foreground">
      Dernière synchronisation : <time dateTime={at.toISOString()}>{when}</time>.
    </p>
  );
}

type Manual = "idle" | "requested" | "running";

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
  // « Synchroniser maintenant » annonce sa fin : sans elle, rien ne dirait que la passe a réussi.
  const [manual, setManual] = useState<Manual>("idle");
  const [done, setDone] = useState(0);
  if (manual === "requested" && indicator.status === "syncing") setManual("running");
  if (manual === "running" && indicator.status !== "syncing") {
    setManual("idle");
    if (indicator.status === "synced") setDone(done + 1);
  }

  function syncNow() {
    if (busy) return;
    setManual("requested");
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
          {skippedSentences(indicator).map((sentence) => (
            <li key={sentence}>{sentence}</li>
          ))}
        </ul>
      )}
      {sync.lastSyncedAt && <LastSync at={sync.lastSyncedAt} now={now} />}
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
        {done > 0 ? `Synchronisation terminée.${done % 2 ? "" : " "}` : ""}
      </p>
    </section>
  );
}
