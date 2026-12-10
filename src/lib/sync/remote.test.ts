import { describe, expect, it } from "vitest";
import { serverTimeKey } from "./remote";

describe("serverTimeKey", () => {
  it("ordonne les horloges du serveur à la microseconde, au-delà de Date.parse", () => {
    expect(serverTimeKey("2026-12-10T16:13:55.133585+00:00")).toBeGreaterThan(
      serverTimeKey("2026-12-10T16:13:55.133584+00:00"),
    );
  });

  it("lit une fraction raccourcie par Postgres (zéros de fin retirés) ou absente", () => {
    expect(serverTimeKey("2026-12-10T16:13:55.1335+00:00")).toBe(
      serverTimeKey("2026-12-10T16:13:55.133500+00:00"),
    );
    expect(serverTimeKey("2026-12-10T16:13:55+00:00")).toBe(
      serverTimeKey("2026-12-10T16:13:55.000000+00:00"),
    );
    expect(serverTimeKey("2026-12-10T16:13:55.14+00:00")).toBeGreaterThan(
      serverTimeKey("2026-12-10T16:13:55.133584+00:00"),
    );
  });
});
