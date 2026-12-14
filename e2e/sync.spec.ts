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

// Synchronisation des personnages et des sorts entre deux appareils (docs/adr/0075, 0078 et 0079,
// #242 et #252), contre la base Supabase locale : deux contextes de navigateur, donc deux
// localStorage, pour un même compte.

/** Les noms des personnages de l'accueil, lus sur leurs liens « Modifier … ». */
async function characterNames(page: Page): Promise<string[]> {
  return page
    .getByRole("link", { name: /^Modifier / })
    .evaluateAll((links) =>
      links.map((link) => (link.getAttribute("aria-label") ?? "").replace(/^Modifier /, "")),
    );
}

/** Un sort de la démo, tel que le fichier de l'application le décrit. */
interface DemoSpell {
  id: string;
  name: string;
  description: string;
}

/** La bibliothèque de sorts, ouverte et chargée. */
async function openSpellLibrary(page: Page) {
  await page.goto("/spells");
  await expect(page.getByRole("button", { name: /^Détails : / }).first()).toBeVisible();
}

/** La section « Synchronisation » dit que tout est passé (la même phrase s'annonce aussi ailleurs). */
async function expectSynced(page: Page) {
  await expect(
    page
      .getByRole("region", { name: "Synchronisation" })
      .getByText("Vos personnages et vos sorts sont synchronisés avec ce compte."),
  ).toBeVisible();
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
      const consent = a.getByRole("heading", {
        level: 2,
        name: "Réunir cet appareil et votre compte ?",
      });
      await expect(consent).toBeFocused();
      await expect(
        a.getByText(
          new RegExp(`Cet appareil contient ${names.length} personnages et \\d+ sorts\\.`),
        ),
      ).toBeVisible();
      const axe = await new AxeBuilder({ page: a }).withTags(AXE_TAGS).analyze();
      expect(axe.violations.map((violation) => violation.id)).toEqual([]);
      // L'adresse longue et les boutons tiennent à 320 px sans faire défiler la page (WCAG 1.4.10).
      await a.setViewportSize({ width: 320, height: 640 });
      const overflow = await a.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);

      // L'accueil dit aussi que l'accord est attendu, en toutes lettres, et tient à 320 px.
      await a.getByRole("link", { name: "Mes personnages" }).click();
      const pending = a.getByRole("link", { name: "Compte (accord attendu)" });
      await expect(pending.getByText("(accord attendu)")).toBeInViewport();
      expect(
        await a.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await a.setViewportSize({ width: 1280, height: 720 });
      await pending.click();
      await a.getByRole("button", { name: "Réunir avec mon compte" }).click();
      await expect(a.getByRole("heading", { level: 2, name: "Connecté" })).toBeFocused();
      // Le premier envoi peut durer : sa fin s'annonce (WCAG 4.1.3).
      await expect(a.getByRole("status").filter({ hasText: /\S/ })).toHaveText(
        /^Vos personnages et vos sorts sont synchronisés avec ce compte\./,
      );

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

  test("un appareil connecté avant les sorts les réunit avec le compte, et l'écran tient à 320 px", async ({
    browser,
    baseURL,
  }) => {
    const email = await createAccount(stack, "spells-consent");
    const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
    try {
      const page = await context.newPage();
      await page.goto("/?demo=1");
      await expect(page.getByRole("link", { name: /^Modifier / }).first()).toBeVisible();
      await page.goto(await generateSignInLink(stack, email, new URL("/account", baseURL).href));
      await page.getByRole("button", { name: "Réunir avec mon compte" }).click();
      await expectSynced(page);

      // L'accord tel que le gardait la version d'avant les sorts (docs/adr/0079), et un sort supprimé
      // depuis : la question revient, pour les sorts seulement.
      await page.evaluate(() => {
        const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? "null");
        const sync = read("dnd-character-manager:v1:sync");
        for (const account of Object.values<{ consentedKinds?: string[] }>(sync.data.accounts)) {
          delete account.consentedKinds;
        }
        localStorage.setItem("dnd-character-manager:v1:sync", JSON.stringify(sync));
        const spells = read("dnd-character-manager:v1:spells");
        const at = new Date().toISOString();
        Object.assign(spells.data[0], { updatedAt: at, deletedAt: at });
        localStorage.setItem("dnd-character-manager:v1:spells", JSON.stringify(spells));
      });
      await page.reload();
      await expect(page.getByText(/^Cet appareil contient \d+ sorts\./)).toBeVisible();
      await expect(
        page.getByText(/^Sur cet appareil, un sort a été supprimé : il le sera aussi/),
      ).toBeVisible();

      // Tout tient à 320 px sans faire défiler la page (WCAG 1.4.10).
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(axe.violations.map((violation) => violation.id)).toEqual([]);

      await page.getByRole("button", { name: "Réunir avec mon compte" }).click();
      await expectSynced(page);
    } finally {
      await context.close();
    }
  });

  test("un personnage reçu retrouve ses sorts ; un sort importé puis supprimé suit", async ({
    browser,
    baseURL,
    request,
  }) => {
    const email = await createAccount(stack, "spells");
    const demo = (await (await request.get("/demo/demo-backup.json")).json()) as {
      characters: { name: string; preparedSpellIds: string[] }[];
      spells: DemoSpell[];
    };
    const caster = demo.characters.find(({ preparedSpellIds }) => preparedSpellIds.length > 0);
    const spell = demo.spells.find(({ id }) => id === caster?.preparedSpellIds[0]);
    if (!caster || !spell) throw new Error("aucun lanceur de sorts dans la démo");

    const first = await browser.newContext();
    const second = await browser.newContext();
    try {
      // Premier appareil : des personnages et leurs sorts, envoyés après l'accord.
      const a = await first.newPage();
      await a.goto("/?demo=1");
      await expect(a.getByRole("link", { name: `Modifier ${caster.name}` })).toBeVisible();
      await a.goto(await generateSignInLink(stack, email, new URL("/account", baseURL).href));
      await a.getByRole("button", { name: "Réunir avec mon compte" }).click();
      await expectSynced(a);

      // Second appareil, vide : la fiche reçue montre ses sorts, la bibliothèque les a tous.
      const b = await second.newPage();
      await b.goto(await generateSignInLink(stack, email, new URL("/account", baseURL).href));
      await expectSynced(b);
      await b.getByRole("link", { name: "Mes personnages" }).click();
      const characterUrl = await b
        .getByRole("link", { name: `Modifier ${caster.name}` })
        .getAttribute("href");
      await b.goto((characterUrl ?? "").replace(/\/edit$/, ""));
      await b.getByRole("tab", { name: "Sorts" }).click();
      await expect(b.getByRole("article", { name: spell.name })).toBeVisible();
      await openSpellLibrary(b);
      await expect(b.getByRole("button", { name: /^Détails : / })).toHaveCount(demo.spells.length);

      // Un import sur le second appareil modifie le sort : le premier reçoit la nouvelle version.
      const description = "Description corrigée par un import sur le second appareil.";
      await b.getByRole("button", { name: "Importer" }).click();
      const dialog = b.getByRole("dialog");
      await dialog.getByLabel("JSON").fill(JSON.stringify([{ ...spell, description }]));
      await dialog.getByRole("button", { name: "Analyser" }).click();
      await dialog.getByRole("button", { name: "Importer (1)" }).click();
      await expect(dialog.getByText("0 ajouté(s), 1 mis à jour")).toBeVisible();

      // Chaque ouverture de l'application lance une passe : on recharge jusqu'à l'arrivée d'une
      // version, envoyée après le regroupement d'une seconde.
      const details = { name: `Détails : ${spell.name}` };
      await expect(async () => {
        await openSpellLibrary(a);
        await a.getByRole("button", details).click();
        await expect(a.getByRole("dialog").getByText(description)).toBeVisible({ timeout: 1_000 });
      }).toPass();

      // Supprimé sur le premier, il disparaît du second.
      await openSpellLibrary(a);
      await a
        .getByRole("row")
        .filter({ has: a.getByRole("button", details) })
        .getByRole("button", { name: "Supprimer" })
        .click();
      await a
        .getByRole("alertdialog")
        .getByRole("button", { name: "Supprimer", exact: true })
        .click();
      await expect(a.getByRole("button", details)).toHaveCount(0);
      await expect(async () => {
        await openSpellLibrary(b);
        await expect(b.getByRole("button", details)).toHaveCount(0, { timeout: 1_000 });
      }).toPass();
      await expect(b.getByRole("button", { name: /^Détails : / })).toHaveCount(
        demo.spells.length - 1,
      );
    } finally {
      await first.close();
      await second.close();
    }
  });
});
