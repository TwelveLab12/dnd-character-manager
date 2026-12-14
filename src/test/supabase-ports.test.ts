// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Linux picks the source port of outgoing connections from 32768 up (`ip_local_port_range`). A local
// database that listens there fails to start whenever one of them holds its port: the CI's `supabase`
// job failed that way, at random (#250).
const FIRST_EPHEMERAL_PORT = 32768;

describe("supabase/config.toml", () => {
  it("keeps every port below the ephemeral range of Linux", () => {
    const config = readFileSync(join(process.cwd(), "supabase/config.toml"), "utf8");
    const ports = [...config.matchAll(/^\s*(\w*port)\s*=\s*(\d+)/gm)].map((match) => ({
      key: match[1],
      port: Number(match[2]),
    }));
    expect(ports).not.toEqual([]);
    expect(ports.filter(({ port }) => port >= FIRST_EPHEMERAL_PORT)).toEqual([]);
  });
});
