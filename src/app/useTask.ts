import { useState } from "react";
import { messageOf } from "./ErrorBoundary";

/** Runs one async action at a time, tracking whether it is busy and how it failed. */
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}
