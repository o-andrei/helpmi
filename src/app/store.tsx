import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import type { Db } from "../db/db";

interface Store {
  db: Db;
  /** Goes up whenever data may have changed, so queries run again. */
  version: number;
  changed: () => void;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ db, children }: { db: Db; children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion((v) => v + 1), []);
  // Returning to a window left open overnight should show the new day.
  useEffect(() => {
    window.addEventListener("focus", changed);
    return () => window.removeEventListener("focus", changed);
  }, [changed]);
  return <StoreContext.Provider value={{ db, version, changed }}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore needs a StoreProvider");
  return store;
}

/** Loads data and reloads it after changes. Undefined until the first load finishes. */
export function useQuery<T>(load: (db: Db) => Promise<T>, key = ""): T | undefined {
  const { db, version } = useStore();
  const [state, setState] = useState<{ data?: T; error?: unknown }>({});
  useEffect(() => {
    let current = true;
    load(db).then(
      (data) => current && setState({ data }),
      (error: unknown) => current && setState({ error }),
    );
    return () => {
      current = false;
    };
    // `load` is a new function on every render; `key` stands in for what it reads.
  }, [db, version, key]);
  if (state.error) throw state.error;
  return state.data;
}
