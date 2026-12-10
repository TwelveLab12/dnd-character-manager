"use client";

import { Loader2, Mail } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AuthService, LinkResult } from "@/lib/auth";
import { authErrorMessage } from "./auth-error-message";
import { CODE_LENGTH, validateCode, validateEmail } from "./validation";

const LINK_MESSAGES: Record<LinkResult, string> = {
  "link-expired": "Ce lien de connexion a expiré ou a déjà servi. Demandez un nouveau code.",
  "link-failed": "La connexion par le lien n'a pas abouti. Demandez un code pour vous connecter.",
};

type Step = "email" | "code";
type Pending = "request" | "resend" | "verify" | null;

function PendingIcon({ visible }: { visible: boolean }) {
  return visible ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : null;
}

/**
 * Connexion en deux étapes (docs/adr/0077) : l'adresse, puis le code à 6 chiffres reçu par e-mail.
 * Le même e-mail porte un lien, qui ouvre la session dans le navigateur où il s'ouvre ; le code
 * marche partout, application installée comprise. Aucun secret à retenir ni à recopier de mémoire :
 * le code se colle (WCAG 3.3.8).
 *
 * Les formulaires passent par `onSubmit` : un échec ne doit jamais effacer la saisie.
 */
export function SignInForm({ auth }: { auth: AuthService }) {
  const ids = useId();
  const emailId = `${ids}-email`;
  const codeId = `${ids}-code`;
  const errorId = `${ids}-error`;
  const sentId = `${ids}-sent`;

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [resent, setResent] = useState(false);
  const [linkResult, setLinkResult] = useState(() => auth.linkResult());

  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const changedStep = useRef(false);

  // Le focus suit l'étape quand la personne en change, pas au premier affichage de la page.
  useEffect(() => {
    if (!changedStep.current) return;
    (step === "code" ? codeRef : emailRef).current?.focus();
  }, [step]);

  function goTo(next: Step) {
    changedStep.current = true;
    setError(null);
    setResent(false);
    setStep(next);
  }

  function forgetLinkResult() {
    if (!linkResult) return;
    auth.dismissLinkResult();
    setLinkResult(null);
  }

  async function sendCode(address: string, kind: "request" | "resend") {
    setPending(kind);
    setError(null);
    try {
      await auth.requestCode(address);
      return true;
    } catch (cause) {
      setError(authErrorMessage(cause));
      return false;
    } finally {
      setPending(null);
    }
  }

  async function onRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    forgetLinkResult();
    const result = validateEmail(email);
    if (!result.ok) {
      setError(result.message);
      emailRef.current?.focus();
      return;
    }
    if (await sendCode(result.value, "request")) {
      setSentTo(result.value);
      setCode("");
      goTo("code");
    } else {
      emailRef.current?.focus();
    }
  }

  async function onResend() {
    if (pending) return;
    setResent(false);
    if (await sendCode(sentTo, "resend")) setResent(true);
    codeRef.current?.focus();
  }

  async function onVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const result = validateCode(code);
    if (!result.ok) {
      setError(result.message);
      codeRef.current?.focus();
      return;
    }
    setPending("verify");
    setError(null);
    setResent(false);
    try {
      // La session arrive par onChange : la page passe alors à l'état connecté.
      await auth.verifyCode(sentTo, result.value);
    } catch (cause) {
      setError(authErrorMessage(cause));
      codeRef.current?.focus();
    } finally {
      setPending(null);
    }
  }

  const errorMessage = error ? (
    <p id={errorId} role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;

  if (step === "email") {
    return (
      <form onSubmit={onRequest} noValidate className="grid gap-4">
        {linkResult && (
          <p role="alert" className="text-sm text-destructive">
            {LINK_MESSAGES[linkResult]}
          </p>
        )}
        <div className="grid gap-2">
          <Label htmlFor={emailId}>Adresse e-mail</Label>
          <Input
            ref={emailRef}
            id={emailId}
            type="email"
            name="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="h-10 max-w-sm"
          />
          {errorMessage}
        </div>
        <Button type="submit" size="lg" className="w-fit" aria-disabled={pending !== null}>
          <PendingIcon visible={pending === "request"} />
          {pending !== "request" && <Mail aria-hidden />}
          Recevoir un code
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={onVerify} noValidate className="grid gap-4">
      <p id={sentId} role="status" className="text-sm text-muted-foreground">
        Si un compte existe pour <strong className="text-foreground">{sentTo}</strong>, un e-mail
        vient de partir avec un code à {CODE_LENGTH} chiffres et un lien de connexion. Pensez à
        regarder dans les courriers indésirables.
      </p>
      <div className="grid gap-2">
        <Label htmlFor={codeId}>Code à {CODE_LENGTH} chiffres</Label>
        <Input
          ref={codeRef}
          id={codeId}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={code}
          onChange={(event) => setCode(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${errorId} ${sentId}` : sentId}
          className="h-10 max-w-40 font-mono text-lg tracking-widest"
        />
        {errorMessage}
      </div>
      <Button type="submit" size="lg" className="w-fit" aria-disabled={pending !== null}>
        <PendingIcon visible={pending === "verify"} />
        Me connecter
      </Button>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => void onResend()}
          aria-disabled={pending !== null}
        >
          <PendingIcon visible={pending === "resend"} />
          Renvoyer un code
        </Button>
        <Button type="button" variant="ghost" onClick={() => goTo("email")}>
          Changer d&rsquo;adresse
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {resent ? "Un nouveau code est parti. Seul le dernier code reçu fonctionne." : ""}
      </p>
    </form>
  );
}
