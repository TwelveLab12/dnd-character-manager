"use client";

import { Download, LogOut, RefreshCw, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadJson, exportBackupToJson } from "@/import-export/exporter";
import type { AuthUser } from "@/lib/auth";
import { anyOf, contentOf, kindsOf, totalOf } from "@/features/shared/document-labels";
import type { ConsentRequest } from "@/lib/sync/consent";
import { useCharacterRepository, useSpellRepository } from "@/repositories/repository-provider";
import { authErrorMessage } from "./auth-error-message";
import { PendingIcon, WAITING } from "./pending";

/** Ce que l'appareil contient, et ce que l'accord en fait : une fusion, jamais un remplacement. */
function contentSentences({ localCounts, unreadable }: ConsentRequest): string {
  const content = contentOf(localCounts);
  const broken = kindsOf((kind) => unreadable.includes(kind));
  return [
    content &&
      `Cet appareil contient ${content}. Ce contenu sera réuni avec celui de votre compte : ce qui manque d'un côté est ajouté depuis l'autre, et vos autres appareils le reçoivent aussi.`,
    broken && `Sur cet appareil, ${broken} ne se lisent pas : ils ne seront ni envoyés ni reçus.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Quelle version reste quand les deux côtés ont le même document (docs/adr/0075, règle c). Dire « la
 * plus récente » serait faux : entre deux sorts sans date, celui du compte gagne, même si l'appareil a
 * importé le sien plus tard (docs/adr/0079).
 */
function conflictSentence({ localCounts }: ConsentRequest): string | null {
  const either = anyOf(localCounts);
  return (
    either &&
    `Si ${either} diffère d'un côté à l'autre, la version modifiée en dernier est gardée ; dans le doute, celle du compte.`
  );
}

/** Les suppressions partent aussi, même quand il reste des documents visibles (#254). */
function deletionSentence({ deletedCounts }: ConsentRequest): string | null {
  const deleted = contentOf(deletedCounts);
  if (deleted === null) return null;
  return totalOf(deletedCounts) === 1
    ? `Sur cet appareil, ${deleted} a été supprimé : il le sera aussi sur votre compte et vos autres appareils, sauf s'il y a été modifié depuis.`
    : `Sur cet appareil, ${deleted} ont été supprimés : ils le seront aussi sur votre compte et vos autres appareils, sauf s'ils y ont été modifiés depuis.`;
}

const BUSY = { send: "Synchronisation en cours…", decline: "Déconnexion…" } as const;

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
  const deletionId = useId();
  const otherAccountId = useId();
  const declineHelpId = useId();
  const hasContent = contentOf(localCounts) !== null;
  const content = contentSentences(request);
  const conflict = conflictSentence(request);
  const deletion = deletionSentence(request);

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
          Vos sorts peuvent maintenant se synchroniser aussi. En attendant votre réponse, la
          synchronisation est en pause, y compris pour vos personnages.
        </p>
      )}
      {content && <p id={contentId}>{content}</p>}
      {/* Pas dans la description du bouton : elle serait trop longue à écouter. */}
      {conflict && <p>{conflict}</p>}
      {deletion && <p id={deletionId}>{deletion}</p>}
      {!alreadySyncing && <p>Rien n&rsquo;est envoyé avant votre réponse.</p>}
      {otherAccount && (
        <p id={otherAccountId} className="flex items-start gap-2 rounded-md border p-3">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong className="font-semibold">Attention :</strong> cet appareil a déjà été
            synchronisé avec un autre compte.
            {hasContent && " Son contenu s’ajoutera à celui de ce compte."}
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
          aria-describedby={[
            content && contentId,
            deletion && deletionId,
            otherAccount && otherAccountId,
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={() => void run("send", onSend)}
        >
          {pending === "send" ? <PendingIcon visible /> : <RefreshCw aria-hidden />}
          {hasContent ? "Réunir avec mon compte" : "Synchroniser cet appareil"}
        </Button>
        <ExportAllButton disabled={pending !== null} />
      </div>

      <div className="grid gap-1">
        <Button
          type="button"
          variant="ghost"
          // « Arrêter la synchronisation de cet appareil » ne tient pas sur une ligne à 320 px.
          className={`h-auto min-h-8 w-fit max-w-full py-1 text-left whitespace-normal ${WAITING}`}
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
