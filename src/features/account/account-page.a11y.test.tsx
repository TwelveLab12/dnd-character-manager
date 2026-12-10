import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { a11yViolations } from "@/test/a11y";
import { FakeAuthService } from "@/test/fake-auth-service";
import { AccountPage } from "./account-page";

const EMAIL = "joueur@example.com";

describe("AccountPage (accessibilité)", () => {
  it("n'a pas de violation WCAG, à chaque étape de la connexion", async () => {
    const user = userEvent.setup();
    const auth = new FakeAuthService({ accounts: [EMAIL], linkResult: "link-expired" });
    const { container } = render(<AccountPage auth={auth} />);

    await screen.findByRole("heading", { level: 2, name: "Se connecter" });
    expect(await a11yViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Recevoir un code" }));
    await screen.findByText("Saisissez votre adresse e-mail.");
    expect(await a11yViolations(container)).toEqual([]);

    await user.type(screen.getByLabelText("Adresse e-mail"), EMAIL);
    await user.click(screen.getByRole("button", { name: "Recevoir un code" }));
    await user.type(await screen.findByLabelText("Code à 6 chiffres"), "000000");
    await user.click(screen.getByRole("button", { name: "Me connecter" }));
    await screen.findByText(/Ce code est incorrect/);
    expect(await a11yViolations(container)).toEqual([]);

    await user.clear(screen.getByLabelText("Code à 6 chiffres"));
    await user.type(screen.getByLabelText("Code à 6 chiffres"), FakeAuthService.VALID_CODE);
    await user.click(screen.getByRole("button", { name: "Me connecter" }));
    await screen.findByRole("heading", { level: 2, name: "Connecté" });
    expect(await a11yViolations(container)).toEqual([]);
  });

  it("se parcourt et se valide entièrement au clavier", async () => {
    const user = userEvent.setup();
    const auth = new FakeAuthService({ accounts: [EMAIL] });
    render(<AccountPage auth={auth} />);
    await screen.findByRole("heading", { level: 2, name: "Se connecter" });

    // Ordre de tabulation : retour, plein écran (s'il est disponible), puis le formulaire.
    await user.tab();
    expect(screen.getByRole("link", { name: "Mes personnages" })).toHaveFocus();
    const email = screen.getByLabelText("Adresse e-mail");
    while (document.activeElement !== email) await user.tab();
    await user.keyboard(`${EMAIL}{Enter}`);

    const code = await screen.findByLabelText("Code à 6 chiffres");
    expect(code).toHaveFocus();
    await user.keyboard(`${FakeAuthService.VALID_CODE}{Enter}`);
    expect(await screen.findByRole("heading", { level: 2, name: "Connecté" })).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("button", { name: "Se déconnecter" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { level: 2, name: "Se connecter" })).toHaveFocus();
  });
});
