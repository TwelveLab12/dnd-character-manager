import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AuthError } from "@/lib/auth/auth-service";
import { FakeAuthService } from "@/test/fake-auth-service";
import { AccountPage } from "./account-page";

const EMAIL = "joueur@example.com";

async function renderSignedOut(auth = new FakeAuthService({ accounts: [EMAIL] })) {
  const user = userEvent.setup();
  render(<AccountPage auth={auth} />);
  await screen.findByRole("heading", { level: 2, name: "Se connecter" });
  return { auth, user };
}

async function requestCode(user: ReturnType<typeof userEvent.setup>, email = EMAIL) {
  await user.type(screen.getByLabelText("Adresse e-mail"), email);
  await user.click(screen.getByRole("button", { name: "Recevoir un code" }));
  return screen.findByLabelText("Code à 6 chiffres");
}

describe("AccountPage", () => {
  it("affiche le titre de la page et le bouton plein écran", async () => {
    await renderSignedOut();
    expect(screen.getByRole("heading", { level: 1, name: "Compte" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mes personnages" })).toBeInTheDocument();
  });

  it("refuse une adresse vide ou mal formée sans rien envoyer", async () => {
    const { auth, user } = await renderSignedOut();
    await user.click(screen.getByRole("button", { name: "Recevoir un code" }));
    const field = screen.getByLabelText("Adresse e-mail");
    expect(screen.getByRole("alert")).toHaveTextContent("Saisissez votre adresse e-mail.");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("Saisissez votre adresse e-mail.");
    expect(field).toHaveFocus();

    await user.type(field, "pas-une-adresse");
    await user.click(screen.getByRole("button", { name: "Recevoir un code" }));
    expect(screen.getByRole("alert")).toHaveTextContent("nom@exemple.fr");
    expect(field).toHaveValue("pas-une-adresse");
    expect(auth.requests).toEqual([]);
  });

  it("demande un code puis passe au champ du code, avec un message neutre", async () => {
    const { auth, user } = await renderSignedOut();
    const code = await requestCode(user, `  ${EMAIL} `);
    expect(auth.requests).toEqual([EMAIL]);
    expect(code).toHaveFocus();
    expect(code).toHaveAttribute("autocomplete", "one-time-code");
    expect(code).toHaveAttribute("inputmode", "numeric");
    expect(code).toHaveAccessibleDescription(
      expect.stringContaining(`Si un compte existe pour ${EMAIL}`),
    );
  });

  it("garde la saisie et le dit quand le code est faux", async () => {
    const { user } = await renderSignedOut();
    const code = await requestCode(user);
    await user.type(code, "000000");
    await user.click(screen.getByRole("button", { name: "Me connecter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce code est incorrect ou a expiré");
    expect(code).toHaveValue("000000");
    expect(code).toHaveFocus();
  });

  it("connecte avec le bon code, collé avec un espace, et donne le focus au nouvel état", async () => {
    const { user } = await renderSignedOut();
    const code = await requestCode(user);
    await user.click(code);
    await user.paste("123 456");
    await user.click(screen.getByRole("button", { name: "Me connecter" }));
    const heading = await screen.findByRole("heading", { level: 2, name: "Connecté" });
    expect(heading).toHaveFocus();
    expect(screen.getByText(EMAIL)).toBeInTheDocument();
  });

  it("déconnecte et revient au formulaire, le focus sur son titre", async () => {
    const auth = new FakeAuthService({ session: { user: { id: "u1", email: EMAIL } } });
    const user = userEvent.setup();
    render(<AccountPage auth={auth} />);
    const connected = await screen.findByRole("heading", { level: 2, name: "Connecté" });
    expect(connected).not.toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Se déconnecter" }));
    const heading = await screen.findByRole("heading", { level: 2, name: "Se connecter" });
    expect(heading).toHaveFocus();
  });

  it("annonce l'attente de la déconnexion et garde le focus sur le bouton (RGAA 7.5)", async () => {
    const auth = new FakeAuthService({ session: { user: { id: "u1", email: EMAIL } } });
    const user = userEvent.setup();
    render(<AccountPage auth={auth} />);
    const signOut = await screen.findByRole("button", { name: "Se déconnecter" });
    const release = auth.hold("signOut");

    await user.click(signOut);
    expect(screen.getByRole("status")).toHaveTextContent("Déconnexion…");
    expect(signOut).toHaveAttribute("aria-disabled", "true");
    expect(signOut).toHaveFocus();

    release();
    expect(await screen.findByRole("heading", { level: 2, name: "Se connecter" })).toHaveFocus();
  });

  it("dit qu'un lien a expiré, jusqu'à la demande suivante", async () => {
    const auth = new FakeAuthService({ accounts: [EMAIL], linkResult: "link-expired" });
    const { user } = await renderSignedOut(auth);
    expect(screen.getByRole("alert")).toHaveTextContent("Ce lien de connexion a expiré");
    await requestCode(user);
    expect(screen.queryByText(/Ce lien de connexion a expiré/)).not.toBeInTheDocument();
    expect(auth.linkResult()).toBeNull();
  });

  it("annonce le délai avant de pouvoir renvoyer un code", async () => {
    const { auth, user } = await renderSignedOut();
    await requestCode(user);
    auth.failNext("requestCode", new AuthError("cooldown", "wait", { retryAfterSeconds: 58 }));
    await user.click(screen.getByRole("button", { name: "Renvoyer un code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("dans 58 secondes");
    expect(screen.getByLabelText("Code à 6 chiffres")).toHaveFocus();
  });

  it("confirme l'envoi d'un nouveau code", async () => {
    const { auth, user } = await renderSignedOut();
    await requestCode(user);
    await user.click(screen.getByRole("button", { name: "Renvoyer un code" }));
    expect(await screen.findByText(/Un nouveau code est parti/)).toBeInTheDocument();
    expect(auth.requests).toEqual([EMAIL, EMAIL]);
  });

  it("revient à l'adresse, gardée, pour la corriger", async () => {
    const { user } = await renderSignedOut();
    await requestCode(user);
    await user.click(screen.getByRole("button", { name: "Changer d’adresse" }));
    const field = screen.getByLabelText("Adresse e-mail");
    expect(field).toHaveValue(EMAIL);
    expect(field).toHaveFocus();
  });

  it("garde l'adresse quand le réseau manque, sans marquer le champ comme invalide", async () => {
    const { auth, user } = await renderSignedOut();
    auth.failNext("requestCode", new AuthError("offline", "net"));
    await user.type(screen.getByLabelText("Adresse e-mail"), EMAIL);
    await user.click(screen.getByRole("button", { name: "Recevoir un code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pas de connexion à Internet");
    const field = screen.getByLabelText("Adresse e-mail");
    expect(field).toHaveValue(EMAIL);
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(field).not.toHaveAccessibleDescription();
  });

  it("annonce de nouveau la même erreur à chaque envoi", async () => {
    const { user } = await renderSignedOut();
    await user.click(screen.getByRole("button", { name: "Recevoir un code" }));
    const first = screen.getByRole("alert");
    await user.keyboard("{Enter}");
    const second = screen.getByRole("alert");
    expect(second).toHaveTextContent("Saisissez votre adresse e-mail.");
    expect(second).not.toBe(first);
  });

  it("annonce l'attente pendant l'envoi du code", async () => {
    const { auth, user } = await renderSignedOut();
    const release = auth.hold("requestCode");
    await user.type(screen.getByLabelText("Adresse e-mail"), EMAIL);
    await user.click(screen.getByRole("button", { name: "Recevoir un code" }));
    expect(screen.getByText("Envoi du code…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recevoir un code" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    release();
    await screen.findByLabelText("Code à 6 chiffres");
    expect(screen.queryByText("Envoi du code…")).not.toBeInTheDocument();
  });

  it("dit que le compte n'existe pas quand le build ne connaît aucun projet", async () => {
    render(<AccountPage auth={null} />);
    expect(screen.getByText(/pas disponible sur cette version/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument(),
    );
  });
});
