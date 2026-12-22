import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { http } from "../http";
import { syncCanvas } from "../ingest/canvas";
import type { SyncResult } from "../ingest/sync";
import { messageOf } from "./ErrorBoundary";
import { useStore } from "./store";

interface Sync {
  syncing: boolean;
  error: string;
  result: SyncResult | null;
  sync: () => Promise<void>;
}

const SyncContext = createContext<Sync | null>(null);

/** Syncs Canvas when the app opens, and shares the outcome with every screen. */
export function SyncProvider({ children }: { children: ReactNode }) {
  const { db, changed } = useStore();
  const [state, setState] = useState<Omit<Sync, "sync">>({ syncing: false, error: "", result: null });
  const sync = useCallback(async () => {
    setState({ syncing: true, error: "", result: null });
    try {
      const result = await syncCanvas(db, http);
      setState({ syncing: false, error: "", result });
      if (result) changed();
    } catch (e) {
      setState({ syncing: false, error: messageOf(e), result: null });
    }
  }, [db, changed]);
  useEffect(() => void sync(), [sync]);
  return <SyncContext.Provider value={{ ...state, sync }}>{children}</SyncContext.Provider>;
}

export function useSync(): Sync {
  const sync = useContext(SyncContext);
  if (!sync) throw new Error("useSync needs a SyncProvider");
  return sync;
}
