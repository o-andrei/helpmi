import { useState } from "react";
import { PROVIDERS, type Provider, type Session } from "../../account/server";
import { cancelSignIn, openBrowser } from "../../ai/browserSignIn";
import { useAccount } from "../../app/account";
import { useTask } from "../../app/useTask";
import { Button, Dialog, ErrorText } from "../ui";
import { Providers } from "./Providers";
import { AccountForm, CodeField, PasswordField, RecoveryCode, TextField, useProof } from "./parts";

export type SignInStep = "sign up" | "confirm" | "sign in" | "forgot" | "reset" | "erase" | "code" | "provider code" | "first password" | "unlock";

const TITLES: Record<SignInStep, string> = {
  "sign up": "Create an account",
  confirm: "Confirm your email",
  "sign in": "Sign in",
  forgot: "Reset your password",
  reset: "Choose a new password",
  erase: "Start again without your data",
  code: "Two-step login",
  "provider code": "Two-step login",
  "first password": "Create a Helpmi password",
  unlock: "Unlock your data",
};
const Text = ({ children }: { children: string }) => <p className="text-[15px]">{children}</p>;

/** Signing up, signing in and getting back in. `resetEmail` is for someone who is signed in here already. */
export function SignInDialog({ start, resetEmail, onClose: close, onSignedIn }: { start: SignInStep; resetEmail?: string; onClose: () => void; onSignedIn: () => void }) {
  const { account } = useAccount();
  const [step, setStep] = useState(start);
  const [email, setEmail] = useState(resetEmail ?? "");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [appCode, setAppCode] = useState("");
  const [session, setSession] = useState<Session>();
  const [newCode, setNewCode] = useState("");
  const [waitingFor, setWaitingFor] = useState<Provider>();
  const { error, run } = useTask();
  const proof = useProof();
  const onClose = () => {
    if (waitingFor) void cancelSignIn();
    if (session) void account.abandon(session);
    close();
  };

  const go = (next: SignInStep) => {
    if (next !== "erase") setEmailCode("");
    if (next === "reset") setPassword("");
    setStep(next);
  };
  /** The emailed code works once, so what it opened is kept for another try. */
  const openReset = async () => {
    const opened = session ?? (await account.checkReset(email, emailCode));
    setSession(opened);
    return opened;
  };
  const goOn = async (opened: Session) => {
    setSession(opened);
    setPassword("");
    setAgain("");
    go(opened.factorId ? "provider code" : (await account.hasKeys(opened)) ? "unlock" : "first password");
  };
  const continueWith = (provider: Provider) =>
    run(async () => {
      setWaitingFor(provider);
      try {
        const opened = await account.signInWith(provider, openBrowser);
        setEmail(opened.email);
        await goOn(opened.session);
      } finally {
        setWaitingFor(undefined);
      }
    });
  const finish = (code: string | null) => {
    if (code) setNewCode(code);
    else onSignedIn();
  };
  const newPassword = (
    <>
      <PasswordField label="New password" isNew value={password} onChange={setPassword} />
      <PasswordField label="New password again" isNew value={again} onChange={setAgain} />
    </>
  );
  const checkAgain = () => {
    if (password !== again) throw new Error("The two passwords are not the same.");
  };
  const link = (text: string, next: SignInStep) => (
    <button type="button" className="text-sm font-medium text-accent underline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => go(next)}>
      {text}
    </button>
  );
  const emailField = <TextField label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />;

  if (newCode) return <RecoveryCode code={newCode} onDone={onSignedIn} />;
  if (waitingFor)
    return (
      <Dialog title={`Continue with ${PROVIDERS[waitingFor]}`} onClose={onClose}>
        <p role="status" className="text-[15px]">
          Finish signing in in your browser…
        </p>
        <div className="mt-6 flex justify-end">
          <Button onClick={() => void cancelSignIn()}>Cancel</Button>
        </div>
      </Dialog>
    );
  return (
    <Dialog title={TITLES[step]} onClose={onClose}>
      {(step === "sign up" || step === "sign in") && (
        <>
          <Providers onChoose={continueWith} />
          <ErrorText>{error}</ErrorText>
        </>
      )}
      {step === "provider code" && session && (
        <AccountForm key={step} action="Continue" onCancel={onClose} onSubmit={async () => goOn(await account.passTwoStep(session, appCode))}>
          <CodeField label="Code from your authenticator app" value={appCode} onChange={setAppCode} />
        </AccountForm>
      )}
      {step === "first password" && session && (
        <AccountForm
          key={step}
          action="Create account"
          onCancel={onClose}
          onSubmit={async () => {
            checkAgain();
            setNewCode(await account.choosePassword(session, email, password));
          }}
        >
          <Text>{`You are signed in as ${email}. This password locks your study data, so nobody else can read it. You type it once on each new computer.`}</Text>
          <PasswordField label="Password (at least 12 characters)" isNew value={password} onChange={setPassword} />
          <PasswordField label="Password again" isNew value={again} onChange={setAgain} />
        </AccountForm>
      )}
      {step === "unlock" && session && (
        <AccountForm
          key={step}
          action="Unlock"
          onCancel={onClose}
          aside={link("Forgot password", "reset")}
          onSubmit={async () => {
            await account.unlock(session, email, password);
            onSignedIn();
          }}
        >
          <Text>{`You are signed in as ${email}. Type your Helpmi password to open your data on this computer.`}</Text>
          <PasswordField label="Helpmi password" value={password} onChange={setPassword} />
        </AccountForm>
      )}
      {step === "sign up" && (
        <AccountForm
          key={step}
          action="Create account"
          onCancel={onClose}
          aside={link("I have an account", "sign in")}
          onSubmit={async () => {
            checkAgain();
            await account.signUp(email, password);
            go("confirm");
          }}
        >
          <Text>Your study data is locked on this computer before it is sent. Nobody else can read it, including the people who make Helpmi.</Text>
          {emailField}
          <PasswordField label="Password (at least 12 characters)" isNew value={password} onChange={setPassword} />
          <PasswordField label="Password again" isNew value={again} onChange={setAgain} />
        </AccountForm>
      )}
      {step === "confirm" && (
        <AccountForm
          key={step}
          action="Continue"
          onCancel={onClose}
          aside={
            <Button small onClick={() => void account.resendCode(email).catch(() => {})}>
              Send again
            </Button>
          }
          onSubmit={async () => {
            await account.confirmEmail(email, emailCode);
            finish((await account.signIn(email, password)).recoveryCode);
          }}
        >
          <Text>{`We sent a code to ${email.trim()}. If you already had an account, no code comes. Sign in instead.`}</Text>
          <CodeField label="Code from the email" value={emailCode} onChange={setEmailCode} />
        </AccountForm>
      )}
      {step === "sign in" && (
        <AccountForm
          key={step}
          action="Sign in"
          onCancel={onClose}
          aside={link("Forgot password", "forgot")}
          onSubmit={async () => {
            await proof.prove(async (typed, code) => finish((await account.signIn(email, typed, code)).recoveryCode));
          }}
        >
          <Text>What is on this computer is combined with your account. Nothing is lost on either side.</Text>
          {emailField}
          {proof.fields()}
        </AccountForm>
      )}
      {step === "forgot" && (
        <AccountForm
          key={step}
          action="Send code"
          onCancel={onClose}
          onSubmit={async () => {
            await account.sendReset(email);
            go("reset");
          }}
        >
          <Text>{resetEmail ? "We will send a code to your email. This computer can still open your data, so you will not need your recovery code." : "We will send a code to your email. You also need the recovery code you saved when you signed up."}</Text>
          {!resetEmail && emailField}
        </AccountForm>
      )}
      {step === "reset" && (
        <AccountForm
          key={step}
          action="Set password"
          onCancel={onClose}
          aside={!resetEmail && link("I lost my recovery code", "erase")}
          onSubmit={async () => {
            checkAgain();
            const opened = await openReset();
            if (opened.factorId) return go("code");
            await account.finishReset(email, opened, password, recoveryCode);
            onSignedIn();
          }}
        >
          {!session && <CodeField label="Code from the email" value={emailCode} onChange={setEmailCode} />}
          {!resetEmail && <TextField label="Recovery code" autoComplete="off" value={recoveryCode} onChange={setRecoveryCode} />}
          {newPassword}
        </AccountForm>
      )}
      {step === "erase" && (
        <AccountForm
          key={step}
          action="Erase the online copy"
          isDanger
          onCancel={onClose}
          onSubmit={async () => {
            const opened = await openReset();
            await account.eraseOnline(opened.factorId ? await account.passTwoStep(opened, appCode) : opened);
            onSignedIn();
          }}
        >
          <Text>Without your password or recovery code, nobody can open the online copy. You can delete it and your account, then create a new one with the same email. What is on your computers stays there.</Text>
          {!session && <CodeField label="Code from the email" value={emailCode} onChange={setEmailCode} />}
          {session?.factorId && <CodeField label="Code from your authenticator app" value={appCode} onChange={setAppCode} />}
        </AccountForm>
      )}
      {step === "code" && session && (
        <AccountForm
          key={step}
          action="Continue"
          onCancel={onClose}
          onSubmit={async () => {
            const passed = await account.passTwoStep(session, appCode);
            setSession(passed);
            setStep("reset");
            await account.finishReset(email, passed, password, recoveryCode);
            onSignedIn();
          }}
        >
          <CodeField label="Code from your authenticator app" value={appCode} onChange={setAppCode} />
        </AccountForm>
      )}
    </Dialog>
  );
}
