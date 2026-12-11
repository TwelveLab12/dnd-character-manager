"use client";

import { CloudUpload, Download, LogOut, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadJson, exportBackupToJson } from "@/import-export/exporter";
import type { AuthUser } from "@/lib/auth";
import { useCharacterRepository, useSpellRepository } from "@/repositories/repository-provider";
import { authErrorMessage } from "./auth-error-message";
import { PendingIcon, WAITING } from "./pending";

function sendLabel(localCount: number): string {
  if (localCount === 0) return "Synchroniser cet appareil";
  if (localCount === 1) return "Envoyer mon personnage";
  return `Envoyer mes ${localCount} personnages`;
}

function countSentence(localCount: number): string {
  if (localCount === 0) {
    return "Cet appareil ne garde que des personnages supprimés : leur suppression sera envoyée à ce compte.";
  }
  const count =
    localCount === 1
      ? "Cet appareil contient un personnage."
      : `Cet appareil contient ${localCount} personnages.`;
  return `${count} Envoyés à ce compte, vous les retrouverez sur vos autres appareils.`;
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

interface ConsentPromptProps {
  user: AuthUser;
  localCount: number;
  otherAccount: boolean;
  onSend: () => Promise<void>;
  onDecline: () => Promise<void>;
}

/**
 * Première connexion sur un appareil qui a déjà des personnages (#242) : rien ne part ni n'arrive
 * avant la réponse. Refuser déconnecte. Le titre de la section est posé par la page.
 */
export function ConsentPrompt({
  user,
  localCount,
  otherAccount,
  onSend,
  onDecline,
}: ConsentPromptProps) {
  const [pending, setPending] = useState<keyof typeof BUSY | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      <p>{countSentence(localCount)} Rien n&rsquo;est envoyé avant votre réponse.</p>
      {otherAccount && (
        <p className="flex items-start gap-2 rounded-md border p-3">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong className="font-semibold">Attention :</strong> cet appareil a déjà été
            synchronisé avec un autre compte. Ses personnages s&rsquo;ajouteront à ceux de ce
            compte.
          </span>
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Les sorts que vous avez ajoutés et l&rsquo;historique de jeu restent sur cet appareil.
      </p>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className={WAITING}
          aria-disabled={pending !== null}
          onClick={() => void run("send", onSend)}
        >
          {pending === "send" ? <PendingIcon visible /> : <CloudUpload aria-hidden />}
          {sendLabel(localCount)}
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
          Ne pas synchroniser cet appareil
        </Button>
        <p id={declineHelpId} className="text-sm text-muted-foreground">
          Vous serez déconnecté ; vos personnages restent sur cet appareil.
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
