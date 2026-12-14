"use client";

import { CloudUpload, Download, LogOut, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadJson, exportBackupToJson } from "@/import-export/exporter";
import type { AuthUser } from "@/lib/auth";
import { contentOf, kindsOf } from "@/features/shared/document-labels";
import type { ConsentRequest } from "@/lib/sync/consent";
import { useCharacterRepository, useSpellRepository } from "@/repositories/repository-provider";
import { authErrorMessage } from "./auth-error-message";
import { PendingIcon, WAITING } from "./pending";

/** Ce que l'envoi emporte, et ce qu'il devient. */
function contentSentences({ localCounts, unreadable }: ConsentRequest): string {
  const content = contentOf(localCounts);
  const deleted = kindsOf((kind) => localCounts[kind] === 0);
  const broken = kindsOf((kind) => unreadable.includes(kind));
  return [
    content &&
      `Cet appareil contient ${content}. Une fois sur ce compte, ce contenu se retrouve sur vos autres appareils.`,
    deleted &&
      `Sur cet appareil, ${deleted} ont été supprimés : leur suppression sera envoyée à ce compte.`,
    broken && `Sur cet appareil, ${broken} ne se lisent pas : ils ne seront pas envoyés.`,
  ]
    .filter(Boolean)
    .join(" ");
}

const BUSY = { send: "Envoi en cours…", decline: "Déconnexion…" } as const;

/** « Exporter tout d'abord » : la même sauvegarde que le panneau Données, lue au moment du clic. */
function ExportAllButton({ disabled }: { disabled: boolean }) {
  const characterRepository = useCharacterRepository();
  const spellRepository = useSpellRepository();

  async function exportAll() {
    const [characters, spells] = await Promise.all([
      characterRepository.list(),
      spellRepository.list(),
    ]);
    downloadJson("sauvegarde.json", exportBackupToJson(characters, spells));
  }

  return (
    <Button
      type="button"
      variant="outline"
      className={`w-fit ${WAITING}`}
      aria-disabled={disabled}
      onClick={() => {
        if (!disabled) void exportAll();
      }}
    >
      <Download aria-hidden />
      Exporter tout d&rsquo;abord
    </Button>
  );
}

interface ConsentPromptProps extends ConsentRequest {
  user: AuthUser;
  onSend: () => Promise<void>;
  onDecline: () => Promise<void>;
}

/**
 * Première connexion sur un appareil qui a déjà des personnages ou des sorts (#242) : rien ne part
 * ni n'arrive avant la réponse. Refuser déconnecte. La question revient une fois sur un appareil déjà
 * connecté, pour ses sorts : le premier accord les excluait (docs/adr/0079). Le titre de la section
 * est posé par la page.
 */
export function ConsentPrompt({ user, onSend, onDecline, ...request }: ConsentPromptProps) {
  const { localCounts, alreadySyncing, otherAccount } = request;
  const [pending, setPending] = useState<keyof typeof BUSY | null>(null);
  const [error, setError] = useState<string | null>(null);
  const contentId = useId();
  const otherAccountId = useId();
  const declineHelpId = useId();

  async function run(kind: keyof typeof BUSY, action: () => Promise<void>) {
    if (pending) return;
    setPending(kind);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="grid gap-4">
      <p>
        Vous êtes connecté avec l&rsquo;adresse{" "}
        <strong className="font-semibold wrap-anywhere">{user.email ?? "inconnue"}</strong>.
      </p>
      {alreadySyncing && (
        <p>
          La synchronisation est en pause en attendant votre réponse, y compris pour vos
          personnages. Voulez-vous envoyer aussi vos sorts à ce compte ?
        </p>
      )}
      <p>
        <span id={contentId}>{contentSentences(request)}</span>
        {!alreadySyncing && " Rien n’est envoyé avant votre réponse."}
      </p>
      {otherAccount && (
        <p id={otherAccountId} className="flex items-start gap-2 rounded-md border p-3">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong className="font-semibold">Attention :</strong> cet appareil a déjà été
            synchronisé avec un autre compte. Son contenu s&rsquo;ajoutera à celui de ce compte.
          </span>
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        L&rsquo;historique de jeu, lui, reste sur cet appareil.
      </p>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className={WAITING}
          aria-disabled={pending !== null}
          aria-describedby={otherAccount ? `${contentId} ${otherAccountId}` : contentId}
          onClick={() => void run("send", onSend)}
        >
          {pending === "send" ? <PendingIcon visible /> : <CloudUpload aria-hidden />}
          {contentOf(localCounts) === null ? "Synchroniser cet appareil" : "Envoyer à mon compte"}
        </Button>
        <ExportAllButton disabled={pending !== null} />
      </div>

      <div className="grid gap-1">
        <Button
          type="button"
          variant="ghost"
          className={`w-fit ${WAITING}`}
          aria-disabled={pending !== null}
          aria-describedby={declineHelpId}
          onClick={() => void run("decline", onDecline)}
        >
          {pending === "decline" ? <PendingIcon visible /> : <LogOut aria-hidden />}
          {alreadySyncing
            ? "Arrêter la synchronisation de cet appareil"
            : "Ne pas synchroniser cet appareil"}
        </Button>
        <p id={declineHelpId} className="text-sm text-muted-foreground">
          {alreadySyncing
            ? "Vous serez déconnecté : vos personnages ne se synchroniseront plus non plus. Tout reste sur cet appareil."
            : "Vous serez déconnecté ; vos personnages et vos sorts restent sur cet appareil."}
        </p>
      </div>

      {/* Toujours rendue : la région existe déjà quand l'attente commence. */}
      <p role="status" className="sr-only">
        {pending ? BUSY[pending] : ""}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
