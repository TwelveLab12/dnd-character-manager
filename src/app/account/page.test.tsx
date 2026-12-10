import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AccountRoute from "./page";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));

// Sans projet Supabase dans le build, le compte n'existe pas (docs/adr/0077).
describe("Route /account", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("répond 404 sans configuration Supabase", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    expect(() => AccountRoute()).toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("affiche la page compte quand le projet est configuré", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54331");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    render(AccountRoute());
    expect(screen.getByRole("heading", { level: 1, name: "Compte" })).toBeInTheDocument();
  });
});
