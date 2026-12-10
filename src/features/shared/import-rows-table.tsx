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
                    Plus ancienne que la version de cet appareil, qu&rsquo;elle remplacera.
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
