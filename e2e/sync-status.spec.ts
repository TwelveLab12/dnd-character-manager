import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { AXE_TAGS, createAccount, generateSignInLink, localStack, url } from "./supabase-local";

// L'état de la synchronisation (#244), contre la base Supabase locale : sur la page Compte, sur le
// bouton « Compte » de l'accueil, et annoncé aux lecteurs d'écran quand le réseau tombe et revient.

/** La page tient à 320 px sans défilement horizontal (WCAG 1.4.10), puis reprend sa taille. */
async function expectReflowAt320(page: Page) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  if (size) await page.setViewportSize(size);
}

test.describe("état de la synchronisation", { tag: "@supabase" }, () => {
  test.skip(!url, "NEXT_PUBLIC_SUPABASE_URL is not set: no local database");

  test("synchronisé, puis hors ligne, puis rétabli", async ({ page, context, baseURL }) => {
    const stack = localStack();
    const email = await createAccount(stack, "status");

    // Appareil vide : connecté sans question d'accord, il se synchronise tout de suite.
    await page.goto(await generateSignInLink(stack, email, new URL("/account", baseURL).href));
    await expect(page.getByRole("heading", { level: 2, name: "Connecté" })).toBeVisible();
    const details = page.getByRole("region", { name: "Synchronisation" });
    await expect(
      details.getByText("Vos personnages et vos sorts sont synchronisés avec ce compte."),
    ).toBeVisible();
    await expect(details.getByText(/^Dernière synchronisation : aujourd'hui à/)).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(axe.violations.map((violation) => violation.id)).toEqual([]);
    await expectReflowAt320(page);

    // À la demande, la fin de la passe s'annonce.
    await details.getByRole("button", { name: "Synchroniser maintenant" }).click();
    await expect(details.getByRole("status")).toHaveText("Synchronisation terminée.");

    // L'accueil montre l'état sur « Compte ».
    await page.getByRole("link", { name: "Mes personnages" }).click();
    const account = page.getByRole("link", { name: /^Compte/ });
    await expect(account).toHaveAccessibleName("Compte (synchronisé)");
    await expectReflowAt320(page);

    // Coupure : l'état change et s'annonce, sur l'accueil comme ailleurs.
    const announcements = page.getByRole("status").filter({ hasText: /\S/ });
    await context.setOffline(true);
    await expect(account).toHaveAccessibleName("Compte (hors ligne)");
    await expect(announcements).toHaveText(
      /^Hors ligne : vos modifications restent sur cet appareil/,
    );

    // Retour du réseau : une passe repart, et le rétablissement s'annonce.
    await context.setOffline(false);
    await expect(account).toHaveAccessibleName("Compte (synchronisé)");
    await expect(announcements).toHaveText("Synchronisation rétablie.");
  });
});
