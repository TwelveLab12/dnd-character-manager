import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ImportRowsTable } from "./import-rows-table";

describe("ImportRowsTable", () => {
  it("signale en texte une mise à jour plus ancienne que la version de l'appareil (ADR 0075, règle d)", () => {
    render(
      <ImportRowsTable
        rows={[
          { status: "update", label: "Yomi", entity: {}, older: true },
          { status: "update", label: "Murrik", entity: {} },
        ]}
      />,
    );
    const warnings = screen.getAllByText(/version plus ancienne que celle de cet appareil/i);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.closest("tr")).toHaveTextContent("Yomi");
  });
});
