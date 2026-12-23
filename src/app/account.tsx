import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type Account, createAccount } from "../account/account";
import { nativeCrypto } from "../account/crypto";
import { createServer, SignedOutError } from "../account/server";
import { getSettings } from "../db/settings";
import { http } from "../http";
import { messageOf } from "./ErrorBoundary";
import { useQuery, useStore } from "./store";

interface AccountSync {
  account: Account;
  /** Undefined when nobody is signed in. */
  email: string | undefined;
  syncing: boolean;
  error: string;
  syncedAt: string | undefined;
  /** Items too large to be kept online. */
  tooLarge: number;
  sync: () => Promise<void>;
}
const AccountContext = createContext<AccountSync | null>(null);

/** Long enough to finish typing a word. */
const PAUSE = 3000;

/** Syncs when the app opens or someone signs in, when its window is used again, and shortly after every change. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const { db, version, changed } = useStore();
  const saved = useQuery(getSettings);
  const account = useMemo(() => createAccount(db, createServer(http), nativeCrypto), [db]);
  const [state, setState] = useState({ syncing: false, error: "", tooLarge: 0, syncedAt: "" });
  const email = saved?.account_email;
  const synced = useRef<string>(undefined);

  const sync = useCallback(async () => {
    setState((s) => ({ ...s, syncing: true }));
    try {
      const outcome = await account.sync();
      setState({ syncing: false, error: "", tooLarge: outcome?.tooLarge ?? 0, syncedAt: outcome ? new Date().toISOString() : "" });
      // Only for something new. Telling the app about every sync would start the next one.
      if (outcome?.isChanged) changed();
    } catch (e) {
      setState((s) => ({ ...s, syncing: false, error: messageOf(e) }));
      if (e instanceof SignedOutError) changed();
    }
  }, [account, changed]);

  useEffect(() => {
    const isNew = synced.current !== email;
    synced.current = email;
    if (!email) return;
    const timer = setTimeout(() => void sync(), isNew ? 0 : PAUSE);
    return () => clearTimeout(timer);
  }, [email, version, sync]);

  const value = { ...state, account, email, sync, syncedAt: state.syncedAt || saved?.account_synced_at };
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountSync {
  const account = useContext(AccountContext);
  if (!account) throw new Error("useAccount needs an AccountProvider");
  return account;
}
