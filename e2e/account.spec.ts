import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

// Connexion par e-mail (docs/adr/0077) contre la base Supabase LOCALE : chaque test crée son
// compte, demande un code dans l'application, puis lit l'e-mail dans Mailpit, le serveur SMTP
// local de la CLI. Étiquette @supabase : le job `supabase` de la CI les lance. Sans URL, ils sont
// sautés ; une URL qui n'est pas locale les fait échouer (ils écrivent dans la base).
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const LOCAL_HOSTS = ["127.0.0.1", "localhost", "[::1]"];
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

interface LocalStack {
  apiUrl: string;
  secretKey: string;
  mailpitUrl: string;
}

/**
 * La clé secrète et l'adresse de Mailpit de la base locale, lues à la demande dans
 * `supabase status`. Ces valeurs sont les mêmes pour toute base locale ; la clé n'est jamais
 * écrite dans un fichier ni dans une variable d'environnement (.claude/kit/supabase.md).
 */
function localStack(): LocalStack {
  const output = execFileSync("pnpm", ["exec", "supabase", "status", "-o", "env"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const values = new Map<string, string>();
  for (const line of output.split("\n")) {
    const match = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
    if (match?.[1] && match[2] !== undefined) values.set(match[1], match[2]);
  }
  const apiUrl = values.get("API_URL");
  const secretKey = values.get("SECRET_KEY");
  const mailpitUrl = values.get("MAILPIT_URL");
  if (!apiUrl || !secretKey) throw new Error("supabase status ne donne pas API_URL et SECRET_KEY");
  if (!mailpitUrl) {
    throw new Error("Mailpit ne tourne pas : la base locale doit démarrer avec son serveur SMTP");
  }
  if (apiUrl !== url)
    throw new Error(`La base locale (${apiUrl}) n'est pas celle du build (${url})`);
  return { apiUrl, secretKey, mailpitUrl };
}

// Sans tiret ni point avant « @ » : une adresse longue sans point de coupure, le cas qui ferait
// défiler la page à 320 px si elle n'était pas coupée (WCAG 1.4.10).
function uniqueEmail(label: string): string {
  return `e2e${label}${Date.now()}${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/** Un compte neuf, confirmé, créé comme depuis le tableau de bord (inscriptions fermées). */
async function createAccount(stack: LocalStack, label: string): Promise<string> {
  const email = uniqueEmail(label);
  const response = await fetch(`${stack.apiUrl}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: stack.secretKey,
      Authorization: `Bearer ${stack.secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, email_confirm: true }),
  });
  expect(response.ok, `création du compte refusée : ${response.status}`).toBe(true);
  return email;
}

interface MailpitSummary {
  ID: string;
}

async function searchMail(stack: LocalStack, email: string): Promise<MailpitSummary[]> {
  const query = encodeURIComponent(`to:"${email}"`);
  const response = await fetch(`${stack.mailpitUrl}/api/v1/search?query=${query}`);
  const body = (await response.json()) as { messages?: MailpitSummary[] };
  return body.messages ?? [];
}

/** Le code et le lien du dernier e-mail reçu à cette adresse. */
async function readSignInEmail(stack: LocalStack, email: string) {
  let messages: MailpitSummary[] = [];
  await expect
    .poll(async () => (messages = await searchMail(stack, email)).length, {
      message: `aucun e-mail reçu pour ${email}`,
    })
    .toBeGreaterThan(0);
  const response = await fetch(`${stack.mailpitUrl}/api/v1/message/${messages[0]?.ID}`);
  const message = (await response.json()) as { HTML: string; Text: string };
  const code = /\b(\d{6})\b/.exec(message.Text)?.[1];
  const link = /href="([^"]*\/auth\/v1\/verify[^"]*)"/
    .exec(message.HTML)?.[1]
    ?.replaceAll("&amp;", "&");
  expect(code, "l'e-mail porte un code à 6 chiffres").toBeTruthy();
  expect(link, "l'e-mail porte un lien de connexion").toBeTruthy();
  return { code: code ?? "", link: link ?? "" };
}

async function requestCode(page: Page, email: string) {
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await expect(page.getByText(`Si un compte existe pour ${email}`)).toBeVisible();
}

test.describe("compte : connexion par e-mail", { tag: "@supabase" }, () => {
  test.skip(!url, "NEXT_PUBLIC_SUPABASE_URL is not set: no local database");

  let stack: LocalStack;

  test.beforeAll(() => {
    const host = new URL(url ?? "").hostname;
    if (!LOCAL_HOSTS.includes(host)) {
      throw new Error(`Refusing a non-local Supabase (${host}): @supabase tests only run locally`);
    }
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
