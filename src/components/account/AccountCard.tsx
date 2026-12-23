import { type ReactNode, useEffect, useState } from "react";
import type { Device } from "../../account/server";
import { useAccount } from "../../app/account";
import { useStore } from "../../app/store";
import { useNow } from "../../app/useNow";
import { useTask } from "../../app/useTask";
import { ago } from "../../domain/ago";
import { Button, Dialog, ErrorText, SettingsCard } from "../ui";
import { AccountForm, CodeField, PasswordField, RecoveryCode, TextField, useProof } from "./parts";
import { SignInDialog, type SignInStep } from "./SignInDialog";

type DialogProps = { onClose: () => void };
const Text = ({ children }: { children: ReactNode }) => <p className="text-[15px]">{children}</p>;

function ChangePassword({ onClose, onForgot }: DialogProps & { onForgot: () => void }) {
  const { account } = useAccount();
  const proof = useProof();
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  return (
    <Dialog title="Change password" onClose={onClose}>
      <AccountForm
        action="Change password"
        onCancel={onClose}
        aside={<Button small onClick={onForgot}>I forgot it</Button>}
        onSubmit={async () => {
          if (next !== again) throw new Error("The two passwords are not the same.");
          if (await proof.prove((password, code) => account.changePassword(password, next, code))) onClose();
        }}
      >
        <Text>Your other computers are signed out. Your recovery code stays the same.</Text>
        {proof.fields("Current password")}
        <PasswordField label="New password (at least 12 characters)" isNew value={next} onChange={setNext} />
        <PasswordField label="New password again" isNew value={again} onChange={setAgain} />
      </AccountForm>
    </Dialog>
  );
}

function ChangeEmail({ email, onClose, onChanged }: DialogProps & { email: string; onChanged: () => void }) {
  const { account } = useAccount();
  const proof = useProof();
  const [next, setNext] = useState("");
  const [isSent, setIsSent] = useState(false);
  const [codes, setCodes] = useState({ old: "", new: "" });
  return (
    <Dialog title="Change email" onClose={onClose}>
      <AccountForm
        action={isSent ? "Change email" : "Send codes"}
        onCancel={onClose}
        onSubmit={async () => {
          if (!isSent) {
            if (await proof.prove((password, code) => account.sendEmailChange(password, next, code))) setIsSent(true);
          } else if (await proof.prove((password, code) => account.finishEmailChange(password, next, codes.old, codes.new, code))) onChanged();
        }}
      >
        {isSent ? (
          <>
            <Text>We sent a code to each address.</Text>
            <CodeField label={`Code sent to ${email}`} value={codes.old} onChange={(old) => setCodes({ ...codes, old })} />
            <CodeField label={`Code sent to ${next.trim()}`} value={codes.new} onChange={(value) => setCodes({ ...codes, new: value })} />
          </>
        ) : (
          <TextField label="New email" type="email" autoComplete="email" value={next} onChange={setNext} />
        )}
        {proof.fields()}
      </AccountForm>
    </Dialog>
  );
}

function NewRecoveryCode({ onClose }: DialogProps) {
  const { account } = useAccount();
  const proof = useProof();
  const [code, setCode] = useState("");
  if (code) return <RecoveryCode code={code} onDone={onClose} />;
  return (
    <Dialog title="New recovery code" onClose={onClose}>
      <AccountForm action="Make a new code" onCancel={onClose} onSubmit={async () => void (await proof.prove(async (password, appCode) => setCode(await account.newRecoveryCode(password, appCode))))}>
        <Text>Your old recovery code stops working.</Text>
        {proof.fields()}
      </AccountForm>
    </Dialog>
  );
}

const asPicture = (svg: string) => (svg.startsWith("data:") ? svg : `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);

function TwoStep({ isOn, onClose }: DialogProps & { isOn: boolean }) {
  const { account } = useAccount();
  const proof = useProof();
  const [setup, setSetup] = useState<{ factorId: string; secret: string; picture: string }>();
  const [code, setCode] = useState("");
  if (isOn)
    return (
      <Dialog title="Turn off two-step login" onClose={onClose}>
        <AccountForm
          action="Turn off"
          isDanger
          onCancel={onClose}
          onSubmit={async () => {
            if (await proof.prove(account.stopTwoStep)) onClose();
          }}
        >
          <Text>Your password alone will then be enough to sign in.</Text>
          {proof.fields()}
        </AccountForm>
      </Dialog>
    );
  return (
    <Dialog title="Turn on two-step login" onClose={onClose}>
      <AccountForm
        key={setup ? "code" : "password"}
        action={setup ? "Turn on" : "Continue"}
        onCancel={onClose}
        onSubmit={async () => {
          if (!setup) return setSetup(await account.startTwoStep(proof.password));
          await account.finishTwoStep(setup.factorId, code);
          onClose();
        }}
      >
        {setup ? (
          <>
            <Text>Scan this with an authenticator app, then type the code it shows.</Text>
            <img src={asPicture(setup.picture)} alt="Square code to scan" className="size-44 self-center rounded-md bg-white p-2" />
            <p className="text-center font-mono text-[13px] break-all text-muted select-all">{setup.secret}</p>
            <CodeField label="Code from your authenticator app" value={code} onChange={setCode} />
          </>
        ) : (
          <>
            <Text>Signing in will also need a code from an app on your phone. If you lose the app you cannot sign in again, so choose one that backs up its codes.</Text>
            {proof.fields()}
          </>
        )}
      </AccountForm>
    </Dialog>
  );
}

function Devices({ onClose, onSignedOut }: DialogProps & { onSignedOut: () => void }) {
  const { account } = useAccount();
  const { busy, error, run } = useTask();
  const [devices, setDevices] = useState<Device[]>();
  const now = useNow();
  useEffect(() => void run(async () => setDevices(await account.devices())), []);
  return (
    <Dialog title="Signed-in computers" onClose={onClose}>
      {!devices && !error && <p role="status" className="text-[15px] text-muted">Loading…</p>}
      <ul className="divide-y divide-line">
        {devices?.map((d) => (
          <li key={d.id} className="flex min-h-14 items-center justify-between gap-4 py-2">
            <div>
              <p className="text-[15px] font-medium">{d.device?.replace(/^Helpmi on /, "") ?? "Computer"}</p>
              <p className="text-[13px] text-muted">{d.is_this ? "This computer" : `Last used ${ago(new Date(d.last_seen_at), now)}`}</p>
            </div>
            {!d.is_this && (
              <Button
                small
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await account.signOutDevice(d.id);
                    setDevices(await account.devices());
                  })
                }
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ErrorText>{error}</ErrorText>
      <p className="mt-3 text-[13px] text-muted">A computer you sign out stops syncing. What it already has stays on it.</p>
      <div className="mt-6 flex justify-end gap-3">
        <Button onClick={onClose}>Close</Button>
        <Button kind="danger" disabled={busy} onClick={() => run(async () => void (await account.signOutEverywhere(), onSignedOut()))}>
          Sign out everywhere
        </Button>
      </div>
    </Dialog>
  );
}

function SignOut({ onClose, onSignedOut }: DialogProps & { onSignedOut: () => void }) {
  const { account } = useAccount();
  const { busy, error, run } = useTask();
  const [isLeftOnline, setIsLeftOnline] = useState(false);
  const leave = (removeData: boolean) =>
    run(async () => {
      // What is not online yet would be gone for good.
      if (removeData && (await account.sync())?.tooLarge) throw new Error("Some items are too large to be online, so they are only on this computer. Keep your data here, or export it first.");
      if (await account.signOut(removeData)) onSignedOut();
      else setIsLeftOnline(true);
    });
  if (isLeftOnline)
    return (
      <Dialog title="Signed out on this computer" onClose={onSignedOut}>
        <Text>Helpmi could not reach the server to end this sign-in there too. If someone else may have used this computer, sign in on any computer and choose Sign out everywhere.</Text>
        <div className="mt-6 flex justify-end">
          <Button kind="primary" onClick={onSignedOut}>
            Got it
          </Button>
        </div>
      </Dialog>
    );
  return (
    <Dialog title="Sign out" onClose={onClose}>
      <Text>Your study data can stay on this computer, or be removed from it. Remove it if you share this computer. It stays in your account either way.</Text>
      <ErrorText>{error}</ErrorText>
      <div className="mt-6 flex justify-end gap-3">
        {/* First, so Enter does not remove anything. */}
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="danger" disabled={busy} onClick={() => leave(true)}>
          Remove it and sign out
        </Button>
        <Button kind="primary" disabled={busy} onClick={() => leave(false)}>
          Keep it and sign out
        </Button>
      </div>
    </Dialog>
  );
}

function DeleteAccount({ onClose, onSignedOut }: DialogProps & { onSignedOut: () => void }) {
  const { account } = useAccount();
  const proof = useProof();
  return (
    <Dialog title="Delete account" onClose={onClose}>
      <AccountForm
        action="Delete account"
        isDanger
        onCancel={onClose}
        onSubmit={async () => {
          if (await proof.prove(account.deleteAccount)) onSignedOut();
        }}
      >
        <Text>This deletes your account and everything in it online, at once and for good. What is on your computers stays there.</Text>
        {proof.fields()}
      </AccountForm>
    </Dialog>
  );
}

type Open = "password" | "email" | "recovery" | "two-step" | "devices" | "sign out" | "delete";

export function AccountCard() {
  const { changed } = useStore();
  const { account, email, error, tooLarge } = useAccount();
  const { busy, error: taskError, run } = useTask();
  const [signIn, setSignIn] = useState<SignInStep>();
  const [open, setOpen] = useState<Open>();
  const [isTwoStepOn, setIsTwoStepOn] = useState(false);
  const close = () => setOpen(undefined);
  const done = () => {
    setSignIn(undefined);
    close();
    changed();
  };
  const signInDialog = signIn && <SignInDialog start={signIn} resetEmail={email} onClose={() => setSignIn(undefined)} onSignedIn={done} />;

  if (!email)
    return (
      <SettingsCard title="Account" about="Optional. Sync your study data between computers. It is locked before it leaves this one, so only you can read it.">
        <div className="flex gap-3">
          <Button kind="primary" onClick={() => setSignIn("sign up")}>
            Create account
          </Button>
          <Button onClick={() => setSignIn("sign in")}>Sign in</Button>
        </div>
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
        {signInDialog}
      </SettingsCard>
    );
  return (
    <SettingsCard title="Account" about="Your study data syncs by itself. API keys, AI sign-ins and your Canvas link never leave this computer.">
      <p className="text-[15px] font-medium break-words">{email}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button onClick={() => setOpen("password")}>Change password</Button>
        <Button onClick={() => setOpen("email")}>Change email</Button>
        <Button
          disabled={busy}
          onClick={() =>
            run(async () => {
              setIsTwoStepOn(await account.twoStep());
              setOpen("two-step");
            })
          }
        >
          Two-step login
        </Button>
        <Button onClick={() => setOpen("recovery")}>New recovery code</Button>
        <Button onClick={() => setOpen("devices")}>Signed-in computers</Button>
      </div>
      <div className="mt-4 flex gap-3 border-t border-line pt-4">
        <Button onClick={() => setOpen("sign out")}>Sign out of Helpmi</Button>
        <Button kind="danger" onClick={() => setOpen("delete")}>
          Delete account
        </Button>
      </div>
      <div className="mt-3 flex flex-col gap-1">
        <ErrorText>{taskError || error}</ErrorText>
        {tooLarge > 0 && <p className="text-[13px] text-muted">{tooLarge === 1 ? "1 item is" : `${tooLarge} items are`} too large to sync and only on this computer.</p>}
      </div>
      {open === "password" && (
        <ChangePassword
          onClose={close}
          onForgot={() => {
            close();
            setSignIn("forgot");
          }}
        />
      )}
      {open === "email" && <ChangeEmail email={email} onClose={close} onChanged={done} />}
      {open === "recovery" && <NewRecoveryCode onClose={close} />}
      {open === "two-step" && <TwoStep isOn={isTwoStepOn} onClose={close} />}
      {open === "devices" && <Devices onClose={close} onSignedOut={done} />}
      {open === "sign out" && <SignOut onClose={close} onSignedOut={done} />}
      {open === "delete" && <DeleteAccount onClose={close} onSignedOut={done} />}
      {signInDialog}
    </SettingsCard>
  );
}
