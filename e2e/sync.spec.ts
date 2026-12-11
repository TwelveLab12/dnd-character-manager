import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  AXE_TAGS,
  createAccount,
  generateSignInLink,
  localStack,
  signInWithCode,
  url,
  type LocalStack,
} from "./supabase-local";

// Synchronisation des personnages entre deux appareils (docs/adr/0075 et 0078, #242), contre la
// base Supabase locale : deux contextes de navigateur, donc deux localStorage, pour un même compte.

/** Les noms des personnages de l'accueil, lus sur leurs liens « Modifier … ». */
async function characterNames(page: Page): Promise<string[]> {
  return page
    .getByRole("link", { name: /^Modifier / })
    .evaluateAll((links) =>
      links.map((link) => (link.getAttribute("aria-label") ?? "").replace(/^Modifier /, "")),
    );
}

test.describe("synchronisation entre deux appareils", { tag: "@supabase" }, () => {
  test.skip(!url, "NEXT_PUBLIC_SUPABASE_URL is not set: no local database");

  let stack: LocalStack;

  test.beforeAll(() => {
    stack = localStack();
  });

  test("les personnages d'un appareil arrivent sur l'autre après l'accord, suppressions comprises", async ({
    browser,
    baseURL,
  }) => {
    const email = await createAccount(stack, "sync");
    const first = await browser.newContext();
    const second = await browser.newContext();
    try {
      // Premier appareil : des personnages créés avant toute connexion.
      const a = await first.newPage();
      await a.goto("/?demo=1");
      await expect(a.getByRole("link", { name: /^Modifier / }).first()).toBeVisible();
      const names = await characterNames(a);
      expect(names.length).toBeGreaterThan(1);

      // La connexion demande l'accord : rien ne part avant.
      await a.getByRole("link", { name: "Compte" }).click();
      await signInWithCode(a, stack, email);
      const consent = a.getByRole("heading", { level: 2, name: "Personnages de cet appareil" });
      await expect(consent).toBeFocused();
      const axe = await new AxeBuilder({ page: a }).withTags(AXE_TAGS).analyze();
      expect(axe.violations.map((violation) => violation.id)).toEqual([]);
      // L'adresse longue et les boutons tiennent à 320 px sans faire défiler la page (WCAG 1.4.10).
      await a.setViewportSize({ width: 320, height: 640 });
      const overflow = await a.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await a.setViewportSize({ width: 1280, height: 720 });
      await a.getByRole("button", { name: `Envoyer mes ${names.length} personnages` }).click();
      await expect(a.getByRole("heading", { level: 2, name: "Connecté" })).toBeFocused();

      // Second appareil, vide : connecté par un lien, sans question, il reçoit les personnages
      // du compte.
      const b = await second.newPage();
      await b.goto(await generateSignInLink(stack, email, new URL("/account", baseURL).href));
      await expect(b).toHaveURL(/\/account/);
      await expect(b.getByRole("heading", { level: 2, name: "Connecté" })).toBeVisible();
      // Sans recharger : la version reçue recharge la liste ouverte.
      await b.getByRole("link", { name: "Mes personnages" }).click();
      await expect.poll(async () => (await characterNames(b)).sort()).toEqual([...names].sort());

      // Une suppression sur le second appareil disparaît du premier.
      const [removed] = names;
      if (!removed) throw new Error("aucun personnage dans la démo");
      await b.getByRole("button", { name: `Supprimer ${removed}` }).click();
      await b
        .getByRole("alertdialog")
        .getByRole("button", { name: "Supprimer", exact: true })
        .click();
      await expect(b.getByRole("link", { name: `Modifier ${removed}` })).toHaveCount(0);

      // Chaque ouverture de l'application lance une passe : on recharge jusqu'à ce que la
      // suppression, envoyée après le regroupement d'une seconde, soit arrivée.
      await a.goto("/");
      await expect(async () => {
        await a.reload();
        await expect(a.getByRole("link", { name: /^Modifier / }).first()).toBeVisible();
        expect(await characterNames(a)).not.toContain(removed);
      }).toPass();
      expect((await characterNames(a)).length).toBe(names.length - 1);
    } finally {
      await first.close();
      await second.close();
    }
  });
});
