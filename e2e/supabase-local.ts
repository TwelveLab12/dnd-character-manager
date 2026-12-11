import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

// Aides des e2e @supabase, qui tournent contre la base Supabase LOCALE : chaque test crée son
// compte, demande un code dans l'application, puis lit l'e-mail dans Mailpit, le serveur SMTP
// local de la CLI. Le job `supabase` de la CI les lance. Sans URL, ils sont sautés ; une URL qui
// n'est pas locale les fait échouer (ils écrivent dans la base).
export const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const LOCAL_HOSTS = ["127.0.0.1", "localhost", "[::1]"];
export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

export interface LocalStack {
  apiUrl: string;
  secretKey: string;
  mailpitUrl: string;
}

/**
 * La clé secrète et l'adresse de Mailpit de la base locale, lues à la demande dans
 * `supabase status`. Ces valeurs sont les mêmes pour toute base locale ; la clé n'est jamais
 * écrite dans un fichier ni dans une variable d'environnement (.claude/kit/supabase.md).
 */
function readLocalStack(): LocalStack {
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
export function uniqueEmail(label: string): string {
  return `e2e${label}${Date.now()}${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/** Un compte neuf, confirmé, créé comme depuis le tableau de bord (inscriptions fermées). */
export async function createAccount(stack: LocalStack, label: string): Promise<string> {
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

export async function searchMail(stack: LocalStack, email: string): Promise<MailpitSummary[]> {
  const query = encodeURIComponent(`to:"${email}"`);
  const response = await fetch(`${stack.mailpitUrl}/api/v1/search?query=${query}`);
  const body = (await response.json()) as { messages?: MailpitSummary[] };
  return body.messages ?? [];
}

/** Le code et le lien du dernier e-mail reçu à cette adresse. */
export async function readSignInEmail(stack: LocalStack, email: string) {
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

export async function requestCode(page: Page, email: string) {
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await expect(page.getByText(`Si un compte existe pour ${email}`)).toBeVisible();
}

/**
 * À appeler dans `beforeAll` : refuse une base qui n'est pas locale, puis lit ses clés.
 */
export function localStack(): LocalStack {
  const host = new URL(url ?? "").hostname;
  if (!LOCAL_HOSTS.includes(host)) {
    throw new Error(`Refusing a non-local Supabase (${host}): @supabase tests only run locally`);
  }
  return readLocalStack();
}

/** Se connecte depuis la page Compte avec le code reçu par e-mail. */
export async function signInWithCode(page: Page, stack: LocalStack, email: string) {
  await requestCode(page, email);
  const { code } = await readSignInEmail(stack, email);
  await page.getByLabel("Code à 6 chiffres").fill(code);
  await page.getByRole("button", { name: "Me connecter" }).click();
}

/**
 * Un lien de connexion pour un deuxième appareil, généré par l'API d'administration de la base
 * locale : aucun e-mail ne part. Un second code pour la même adresse serait refusé pendant une
 * minute (`max_frequency` de supabase/config.toml).
 */
export async function generateSignInLink(
  stack: LocalStack,
  email: string,
  redirectTo: string,
): Promise<string> {
  const response = await fetch(`${stack.apiUrl}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: {
      apikey: stack.secretKey,
      Authorization: `Bearer ${stack.secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ type: "magiclink", email, redirect_to: redirectTo }),
  });
  expect(response.ok, `lien de connexion refusé : ${response.status}`).toBe(true);
  const body = (await response.json()) as {
    action_link?: string;
    properties?: { action_link?: string };
  };
  const link = body.action_link ?? body.properties?.action_link;
  expect(link, "l'API rend un lien de connexion").toBeTruthy();
  return link ?? "";
}
