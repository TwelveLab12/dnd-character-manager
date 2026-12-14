import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ImportRow } from "@/import-export/preview-import";
import { ImportDialog } from "./import-dialog";

function renderDialog(rows: ImportRow<{ id: string }>[]) {
  render(
    <ImportDialog
      open
      title="Importer"
      description="Collez du JSON."
      parseEntries={() => ({ ok: true, entries: rows })}
      preview={() => rows}
      onImport={vi.fn(async () => ({ added: 0, updated: rows.length, skipped: 0 }))}
    />,
  );
}

async function analyze() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("JSON"), "{{}");
  await user.click(screen.getByRole("button", { name: "Analyser" }));
}

describe("ImportDialog : version plus ancienne (docs/adr/0078)", () => {
  it("le bouton Importer annonce les fiches plus anciennes, que l'aperçu hors du clavier ne dit pas (RGAA 7.5)", async () => {
    renderDialog([
      { status: "update", label: "Yomi", entity: { id: "yomi" }, older: true },
      { status: "update", label: "Murrik", entity: { id: "murrik" }, older: true },
      { status: "update", label: "Sel", entity: { id: "sel" } },
    ]);
    await analyze();

    expect(screen.getByRole("button", { name: /Importer \(3\)/ })).toHaveAccessibleDescription(
      "2 versions importées sont plus anciennes que celles de cet appareil, qu’elles remplaceront.",
    );
  });

  it("sans version plus ancienne, ni récapitulatif ni description", async () => {
    renderDialog([{ status: "update", label: "Yomi", entity: { id: "yomi" } }]);
    await analyze();

    expect(screen.getByRole("button", { name: /Importer \(1\)/ })).not.toHaveAttribute(
      "aria-describedby",
    );
    expect(screen.queryByText(/plus ancienne/)).not.toBeInTheDocument();
  });
});
