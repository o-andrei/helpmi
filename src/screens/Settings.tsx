import { useEffect, useRef, useState } from "react";
import type { Route } from "../app/routes";
import { useQuery, useStore } from "../app/store";
import { useSync } from "../app/sync";
import { useTask } from "../app/useTask";
import { cancelSignIn, openBrowser } from "../ai/browserSignIn";
import { CHATGPT, chatGptAccount, chatGptToken, signInChatGpt, signOutChatGpt } from "../ai/chatGpt";
import { listModels, PROVIDERS } from "../ai/client";
import { connectOpenRouter, OPENROUTER, OPENROUTER_FREE_MODEL } from "../ai/openRouter";
import { AccountCard } from "../components/account/AccountCard";
import { FileInput } from "../components/FilePicker";
import { Button, Dialog, ErrorText, Field, fieldClass, PageHeader, Segmented, SettingsCard } from "../components/ui";
import { getSettings, saveSettings, type SettingKey } from "../db/settings";
import { exportData, importData } from "../db/transfer";
import { ago } from "../domain/ago";
import { toLocalDate } from "../domain/due";
import { saveTextFile } from "../files/saveFile";
import { http } from "../http";
import { normalizeFeedUrl } from "../ingest/canvas";

type Values = Partial<Record<SettingKey, string>>;

const THEMES = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["system", "System"],
] as const;

// Settings save as the user types. The queue keeps the last keystroke last.
let writes: Promise<void> = Promise.resolve();

function useSave() {
  const { db, changed } = useStore();
  const [, setState] = useState<null>(null);
  return (values: Values) => {
    writes = writes
      .then(() => saveSettings(db, values))
      .then(changed, (error: unknown) =>
        // Throwing while rendering hands the error to the ErrorBoundary.
        setState(() => {
          throw error;
        }),
      );
    return writes;
  };
}

function CanvasSync({ saved }: { saved: Values }) {
  const save = useSave();
  const { syncing, error, result, sync } = useSync();
  const { error: linkError, run } = useTask();
  const [link, setLink] = useState(saved.canvas_ics_url ?? "");

  function edit(value: string) {
    setLink(value);
    try {
      void save({ canvas_ics_url: value.trim() && normalizeFeedUrl(value) });
    } catch {
      // Not a whole link yet. "Sync now" explains what is wrong with it.
    }
  }
  const syncNow = () =>
    run(async () => {
      await save({ canvas_ics_url: normalizeFeedUrl(link) });
      await sync();
    });
  const last = saved.last_synced_at;

  return (
    <SettingsCard title="Canvas sync" about="Paste your Canvas calendar feed URL to import assignments automatically.">
      <form
        className="flex gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void syncNow();
        }}
      >
        <input aria-label="Calendar feed link" placeholder="In Canvas: Calendar > Calendar Feed" className={fieldClass} value={link} onChange={(e) => edit(e.target.value)} />
        <Button type="submit" className="shrink-0" disabled={syncing}>
          {syncing ? "Syncing…" : "Sync now"}
        </Button>
      </form>
      <div className="mt-3 text-[13px] text-muted">
        <ErrorText>{linkError || error}</ErrorText>
        {last && (
          <p>
            Last synced {ago(new Date(last), new Date())}
            {result && ` · ${result.created} new, ${result.updated} updated`}
          </p>
        )}
      </div>
    </SettingsCard>
  );
}

function Appearance({ saved }: { saved: Values }) {
  const save = useSave();
  const [name, setName] = useState(saved.name ?? "");
  const theme = THEMES.find(([value]) => value === saved.theme)?.[0] ?? "system";
  return (
    <SettingsCard title="Appearance" about="Choose how Helpmi looks.">
      <Segmented label="Theme" options={THEMES} value={theme} onChange={(value) => save({ theme: value })} />
      <div className="mt-4 max-w-[264px]">
        <Field label="Your name, for the greeting (optional)">
          <input
            className={fieldClass}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              void save({ name: e.target.value.trim() });
            }}
          />
        </Field>
      </div>
    </SettingsCard>
  );
}

// Text that is not an address yet counts as its own server, so a key never survives a change to it.
const originOf = (url: string) => (URL.canParse(url) ? new URL(url).origin : url);

const NOTES: Record<string, string> = {
  [OPENROUTER]: "One free account gives you many companies' models. The free ones allow a limited number of requests a day.",
  [CHATGPT]: "Use the ChatGPT Go, Plus, Pro or Business plan you already pay for. Requests from Helpmi count toward its limits.",
};

function AiInsert({ saved }: { saved: Values }) {
  const { db, changed } = useStore();
  const save = useSave();
  const { busy, error, run } = useTask();
  const [form, setForm] = useState({
    ai_base_url: saved.ai_base_url || (PROVIDERS[0][0] as string),
    ai_api_key: saved.ai_api_key ?? "",
    ai_model: saved.ai_model ?? "",
  });
  const [models, setModels] = useState<string[]>([]);
  // Not simply "has a key", which would hide the key box while someone types in it.
  const [linked, setLinked] = useState(!!form.ai_api_key);
  const [signingIn, setSigningIn] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const provider = form.ai_base_url;
  const isListed = PROVIDERS.some(([url]) => url === provider);
  const account = chatGptAccount(saved);
  const isConnected = provider === CHATGPT ? account.signedIn : provider === OPENROUTER && linked;

  const set = (patch: Partial<typeof form>) => {
    setForm({ ...form, ...patch });
    return save({ ai_base_url: provider, ...patch });
  };
  // A key belongs to one server, so it must never be sent to another one.
  const changeAddress = (url: string) => {
    if (originOf(url) === originOf(provider)) return void set({ ai_base_url: url });
    setModels([]);
    setLinked(false);
    void set({ ai_base_url: url, ai_api_key: "", ai_model: "" });
  };
  const loadModels = async () => {
    const apiKey = provider === CHATGPT ? await chatGptToken(db, http) : form.ai_api_key;
    const list = await listModels({ baseUrl: provider, apiKey }, http);
    setModels(list);
    return list;
  };
  const signIn = (action: () => Promise<void>) =>
    run(async () => {
      setSigningIn(true);
      try {
        await action();
      } finally {
        setSigningIn(false);
      }
    });
  const connect = () =>
    signIn(async () => {
      await set({ ai_api_key: await connectOpenRouter(http, openBrowser), ai_model: OPENROUTER_FREE_MODEL });
      setLinked(true);
    });
  const disconnect = () => {
    setLinked(false);
    void set({ ai_api_key: "", ai_model: "" });
  };
  const typeKey = (key: string) => void set({ ai_api_key: key, ...(provider === OPENROUTER && !form.ai_model && { ai_model: OPENROUTER_FREE_MODEL }) });
  const continueWithChatGpt = (another = false) =>
    signIn(async () => {
      const isFirst = !account.email || another;
      try {
        await signInChatGpt(db, http, openBrowser, another);
      } finally {
        changed();
      }
      setWelcome(isFirst);
      const list = await loadModels();
      await set({ ai_model: list.includes(form.ai_model) ? form.ai_model : (list[0] ?? "") });
    });
  const signOut = () => run(() => signOutChatGpt(db, http).finally(changed));

  return (
    <SettingsCard title="AI insert" about="Your key or sign-in is stored only on this device and sent only to the provider you choose. So is the text you ask the AI to read.">
      <div className="flex flex-col gap-4">
        <div className="flex gap-4">
          <Field label="Provider">
            <select disabled={signingIn} className={fieldClass} value={isListed ? provider : "other"} onChange={(e) => changeAddress(e.target.value === "other" ? "https://" : e.target.value)}>
              {PROVIDERS.map(([url, name]) => (
                <option key={url} value={url}>
                  {name}
                </option>
              ))}
              <option value="other">Other (OpenAI-compatible)</option>
            </select>
          </Field>
          {!isListed && (
            <Field label="Address">
              <input className={fieldClass} value={provider} onChange={(e) => changeAddress(e.target.value.trim())} />
            </Field>
          )}
        </div>
        {NOTES[provider] && <p className="text-sm text-muted">{NOTES[provider]}</p>}

        {signingIn ? (
          <div className="flex items-center gap-4">
            <p role="status" className="text-[15px]">
              Finish signing in in your browser…{provider === CHATGPT && " ChatGPT may ask twice the first time."}
            </p>
            <Button onClick={() => cancelSignIn()}>Cancel</Button>
          </div>
        ) : isConnected ? (
          <div className="flex items-center gap-4">
            <p role="status" className="min-w-0 text-[15px] break-words">
              {provider === CHATGPT ? (
                <>
                  Using ChatGPT plan · {account.email} ·{" "}
                  <a className="font-medium text-accent underline" href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">
                    Manage usage
                  </a>
                </>
              ) : (
                "Connected to OpenRouter"
              )}
            </p>
            <Button className="ml-auto shrink-0" disabled={busy} onClick={provider === CHATGPT ? signOut : disconnect}>
              {provider === CHATGPT ? "Sign out" : "Disconnect"}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {provider === OPENROUTER && (
              <Button kind="primary" disabled={busy} onClick={connect}>
                Connect OpenRouter
              </Button>
            )}
            {provider === CHATGPT && (
              <Button kind="primary" disabled={busy} onClick={() => continueWithChatGpt()}>
                Continue with ChatGPT
              </Button>
            )}
            {provider === CHATGPT && account.email && (
              <Button disabled={busy} onClick={() => continueWithChatGpt(true)}>
                Use another account
              </Button>
            )}
          </div>
        )}

        {provider !== CHATGPT && !isConnected && (
          <Field label={provider === OPENROUTER ? "Or paste an API key" : "API key"}>
            <input type="password" autoComplete="off" className={fieldClass} value={form.ai_api_key} onChange={(e) => typeKey(e.target.value.trim())} />
          </Field>
        )}
        {(isConnected || (provider !== CHATGPT && (provider !== OPENROUTER || !!form.ai_api_key))) && (
          <div className="flex items-end gap-3">
            <Field label="Model">
              <input list="ai-models" autoComplete="off" placeholder="Load the list, or type a model name" className={fieldClass} value={form.ai_model} onChange={(e) => set({ ai_model: e.target.value.trim() })} />
            </Field>
            <datalist id="ai-models">
              {models.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await loadModels();
                })
              }
            >
              {busy && !signingIn ? "Loading…" : "Load models"}
            </Button>
          </div>
        )}
        <ErrorText>{error}</ErrorText>
        {models.length > 0 && <p className="text-[13px] text-muted">Loaded {models.length} models. Choose one from the Model box.</p>}
      </div>
      {welcome && (
        <Dialog title="You're using your ChatGPT plan" onClose={() => setWelcome(false)}>
          <p className="text-[15px]">When you ask Helpmi's AI to read something, it uses your ChatGPT plan. You can see and limit this in ChatGPT's settings.</p>
          <div className="mt-6 flex justify-end">
            <Button kind="primary" onClick={() => setWelcome(false)}>
              Got it
            </Button>
          </div>
        </Dialog>
      )}
    </SettingsCard>
  );
}

function DataCard({ onImported }: { onImported: () => void }) {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState("");

  const exportAll = () =>
    run(async () => {
      setMessage("");
      const isSaved = await saveTextFile(`helpmi-${toLocalDate(new Date())}.helpmi`, await exportData(db));
      if (isSaved) setMessage("Exported. Your API key and Canvas link are not in the file.");
    });
  const importAll = (mode: "merge" | "replace") =>
    run(async () => {
      if (!file) return;
      setFile(undefined);
      setMessage("");
      const count = await importData(db, await file.text(), mode);
      changed();
      onImported();
      setMessage(`Imported ${count} item${count === 1 ? "" : "s"}.`);
    });

  return (
    <SettingsCard title="Data" about="Export your Helpmi setup to a file, or import it on another computer.">
      <div className="flex gap-3">
        <Button kind="primary" disabled={busy} onClick={exportAll}>
          Export settings
        </Button>
        <label className="relative cursor-pointer rounded-md border border-line bg-surface px-4 py-2.5 text-[15px] leading-[18px] font-semibold text-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent hover:bg-accent-soft">
          Import settings
          <FileInput label="Import settings" accept={[".helpmi", ".json"]} disabled={busy} onFiles={([chosen]) => setFile(chosen)} />
        </label>
      </div>
      <div className="mt-3 text-[13px] text-muted">
        <ErrorText>{error}</ErrorText>
        {message && <p role="status">{message}</p>}
      </div>
      {file && (
        <Dialog title={`Import ${file.name}`} onClose={() => setFile(undefined)}>
          <p className="text-[15px]">Merge adds what is in the file and keeps what you have. When both have the same item, the newer one wins.</p>
          <p className="mt-3 text-[15px]">Replace deletes everything in Helpmi first, also on your other computers if you sync. This cannot be undone.</p>
          <div className="mt-6 flex justify-end gap-3">
            <Button kind="danger" className="mr-auto" onClick={() => importAll("replace")}>
              Replace everything
            </Button>
            <Button onClick={() => setFile(undefined)}>Cancel</Button>
            <Button kind="primary" onClick={() => importAll("merge")}>
              Merge
            </Button>
          </div>
        </Dialog>
      )}
    </SettingsCard>
  );
}

/** The account is last, so a button that is about it scrolls down to it. */
function AccountPlace({ route }: { route: Route }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if ("part" in route) place.current?.scrollIntoView({ block: "end" });
  }, [route]);
  return (
    <div ref={place}>
      <AccountCard />
    </div>
  );
}

export function Settings({ route }: { route: Route }) {
  const saved = useQuery(getSettings);
  const [imports, setImports] = useState(0);
  if (!saved) return null;
  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex max-w-[760px] flex-col gap-5">
        <CanvasSync saved={saved} />
        <Appearance key={`${imports}-${imports ? saved.name : ""}`} saved={saved} />
        <AiInsert saved={saved} />
        <DataCard onImported={() => setImports((n) => n + 1)} />
        <AccountPlace route={route} />
      </div>
    </>
  );
}
