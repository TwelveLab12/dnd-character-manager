import { TriangleAlert } from "lucide-react";
import type { ImportRow } from "@/import-export/preview-import";

const STATUS_LABELS: Record<ImportRow<unknown>["status"], string> = {
  new: "Nouveau",
  update: "Mise à jour",
  identical: "Identique",
  invalid: "Invalide",
};

/**
 * Table de preview d'import (statut + erreurs par ligne), déjà bornée en hauteur et scrollable —
 * partagée entre l'import personnages/sorts (`ImportDialog`) et l'import de sauvegarde
 * (`ImportBackupDialog`, qui en affiche deux côte à côte, une par collection).
 */
export function ImportRowsTable<T>({ rows }: { rows: ImportRow<T>[] }) {
  return (
    <div className="max-h-64 overflow-y-auto rounded-md border">
      <table className="w-full text-sm">
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.label}-${index}`} className="border-b last:border-0">
              <td className="p-2 font-medium">{row.label}</td>
              <td className="p-2">
                <span
                  className={
                    row.status === "invalid" ? "text-destructive" : "text-muted-foreground"
                  }
                >
                  {STATUS_LABELS[row.status]}
                </span>
                {row.older && (
                  // Le texte porte l'avertissement ; l'icône n'est qu'un repère (RGAA 3.1).
                  <p className="mt-1 flex items-start gap-1 text-xs text-foreground">
                    <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
                    Version plus ancienne que celle de cet appareil, qu&rsquo;elle remplacera.
                  </p>
                )}
                {row.errors && (
                  <ul className="mt-1 list-disc pl-4 text-xs text-destructive">
                    {row.errors.map((message, messageIndex) => (
                      <li key={messageIndex}>{message}</li>
                    ))}
                  </ul>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Nombre de lignes qui remplaceront une version plus récente de l'appareil (ADR 0078). */
export function countOlderRows(rows: readonly ImportRow<unknown>[] | null): number {
  return rows?.filter((row) => row.older).length ?? 0;
}

/**
 * Récapitulatif des versions plus anciennes, sous l'aperçu. Le bouton « Importer » le cite en
 * `aria-describedby` : l'aperçu n'est pas sur le chemin du clavier, l'avertissement doit être
 * entendu avant l'action (RGAA 7.5, WCAG 3.3.4).
 */
export function OlderRowsWarning({
  id,
  count,
  content,
}: {
  id: string;
  count: number;
  /** Ce que ces versions sont, quand l'import en mélange : « un personnage et 2 sorts ». */
  content?: string | null;
}) {
  if (count === 0) return null;
  const detail = content ? ` (${content})` : "";
  return (
    <p id={id} className="flex items-start gap-1 text-sm">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      {count === 1
        ? `1 version importée${detail} est plus ancienne que celle de cet appareil, qu’elle remplacera.`
        : `${count} versions importées${detail} sont plus anciennes que celles de cet appareil, qu’elles remplaceront.`}
    </p>
  );
}
