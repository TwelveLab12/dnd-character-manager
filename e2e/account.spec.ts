import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import {
  AXE_TAGS,
  createAccount,
  localStack,
  readSignInEmail,
  requestCode,
  searchMail,
  uniqueEmail,
  url,
  type LocalStack,
} from "./supabase-local";

// Connexion par e-mail (docs/adr/0077) contre la base Supabase locale (aides dans
// ./supabase-local.ts). Étiquette @supabase : le job `supabase` de la CI les lance.
test.describe("compte : connexion par e-mail", { tag: "@supabase" }, () => {
  test.skip(!url, "NEXT_PUBLIC_SUPABASE_URL is not set: no local database");

  let stack: LocalStack;

  test.beforeAll(() => {
    stack = localStack();
  });

  test("se connecte avec le code reçu, reste connecté au rechargement, puis se déconnecte", async ({
    page,
  }) => {
    const email = await createAccount(stack, "code");
    await page.goto("/");
    await page.getByRole("link", { name: "Compte" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Compte" })).toBeVisible();

    await requestCode(page, email);
    const codeField = page.getByLabel("Code à 6 chiffres");
    await expect(codeField).toBeFocused();
    // L'étape du code, avec son message, est un état à part entière de la page.
    const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(axe.violations.map((violation) => violation.id)).toEqual([]);

    const { code } = await readSignInEmail(stack, email);
    await codeField.fill(code);
    await page.getByRole("button", { name: "Me connecter" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Connecté" })).toBeFocused();
    await expect(page.getByText(email)).toBeVisible();

    // L'adresse, longue et sans point de coupure, ne fait pas défiler la page à 320 px.
    await page.setViewportSize({ width: 320, height: 640 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // La session est gardée par le navigateur.
    await page.reload();
    await expect(page.getByRole("heading", { level: 2, name: "Connecté" })).toBeVisible();

    await page.getByRole("button", { name: "Se déconnecter" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Se connecter" })).toBeFocused();
  });

  test("le lien de l'e-mail ouvre la session dans un autre navigateur", async ({
    page,
    browser,
  }) => {
    const email = await createAccount(stack, "link");
    await page.goto("/account");
    await requestCode(page, email);
    const { link } = await readSignInEmail(stack, email);

    // Mode implicit : le lien ne dépend pas du navigateur qui a fait la demande.
    const other = await browser.newContext();
    try {
      const otherPage = await other.newPage();
      await otherPage.goto(link);
      await expect(otherPage).toHaveURL(/\/account/);
      await expect(otherPage.getByRole("heading", { level: 2, name: "Connecté" })).toBeVisible();
      await expect(otherPage.getByText(email)).toBeVisible();
    } finally {
      await other.close();
    }
  });

  test("une adresse sans compte reçoit le même message, et aucun e-mail ne part", async ({
    page,
  }) => {
    const email = uniqueEmail("unknown");
    await page.goto("/account");
    await requestCode(page, email);
    await expect(page.getByLabel("Code à 6 chiffres")).toBeFocused();
    // La réponse du serveur est arrivée avant le message : un e-mail serait déjà dans Mailpit.
    expect(await searchMail(stack, email)).toEqual([]);
  });
});
