import { type FormEvent, type ReactNode, useState } from "react";
import { NeedsCodeError } from "../../account/account";
import { useTask } from "../../app/useTask";
import { copyText } from "../../clipboard";
import { Button, Checkbox, Dialog, ErrorText, Field, fieldClass } from "../ui";

export function TextField({ label, value, onChange, ...props }: { label: string; value: string; onChange: (value: string) => void; type?: string; autoComplete?: string; inputMode?: "numeric" }) {
  return (
    <Field label={label}>
      <input required className={fieldClass} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
    </Field>
  );
}
export const PasswordField = ({ label, value, onChange, isNew }: { label: string; value: string; onChange: (value: string) => void; isNew?: boolean }) => (
  <TextField label={label} type="password" autoComplete={isNew ? "new-password" : "current-password"} value={value} onChange={onChange} />
);
export const CodeField = ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => (
  <TextField label={label} inputMode="numeric" autoComplete="one-time-code" value={value} onChange={onChange} />
);

interface FormProps {
  action: string;
  isDanger?: boolean;
  onSubmit: () => Promise<void>;
  onCancel: () => void;
  children: ReactNode;
  /** Next to the buttons. */
  aside?: ReactNode;
}
export function AccountForm({ action, isDanger, onSubmit, onCancel, children, aside }: FormProps) {
  const { busy, error, run } = useTask();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(onSubmit);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {children}
      <ErrorText>{error}</ErrorText>
      <div className="mt-2 flex items-center justify-end gap-3">
        {aside && <div className="mr-auto">{aside}</div>}
        <Button onClick={onCancel}>Cancel</Button>
        <Button kind={isDanger ? "danger" : "primary"} type="submit" disabled={busy}>
          {busy ? "One moment…" : action}
        </Button>
      </div>
    </form>
  );
}

/** Asks for the password, and for the authenticator code when the account turns out to need one. */
export function useProof() {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  return {
    password,
    code,
    /** Runs what needs the proof. False when the code still has to be typed. */
    prove: async (action: (password: string, code: string) => Promise<void>): Promise<boolean> => {
      try {
        await action(password, code);
        return true;
      } catch (e) {
        if (!(e instanceof NeedsCodeError)) throw e;
        setNeedsCode(true);
        return false;
      }
    },
    fields: (label = "Password") => (
      <>
        <PasswordField label={label} value={password} onChange={setPassword} />
        {needsCode && <CodeField label="Code from your authenticator app" value={code} onChange={setCode} />}
      </>
    ),
  };
}

/** Shown once, so it cannot be closed before the user says it is saved. */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [isSaved, setIsSaved] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const { error, run } = useTask();
  return (
    <Dialog title="Save your recovery code" onClose={() => isSaved && onDone()}>
      <p className="text-[15px]">Only you can read your data, so nobody can reset your password for you. If you forget it, this code gets your data back.</p>
      <p className="mt-3 text-[15px]">Keep it somewhere other than this computer, such as a password manager or on paper. It is not shown again.</p>
      <p aria-label="Recovery code" className="mt-4 rounded-md border border-line bg-canvas px-4 py-3 text-center font-mono text-[15px] leading-6 break-words select-all">
        {code}
      </p>
      <ErrorText>{error}</ErrorText>
      <label className="mt-4 flex items-center gap-2.5 text-[15px]">
        <Checkbox label="I saved this code" checked={isSaved} onChange={setIsSaved} />I saved this code
      </label>
      <div className="mt-6 flex justify-end gap-3">
        <Button
          onClick={() =>
            run(async () => {
              await copyText(code);
              setIsCopied(true);
            })
          }
        >
          {isCopied ? "Copied" : "Copy"}
        </Button>
        <Button kind="primary" disabled={!isSaved} onClick={onDone}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
