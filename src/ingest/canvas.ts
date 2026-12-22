import type { Db } from "../db/db";
import { getSetting, setSetting } from "../db/settings";
import type { AssignmentDraft } from "./draft";
import { parseCanvasIcs } from "./ics";
import { applyDrafts, type SyncResult } from "./sync";

export type Get = (url: string) => Promise<Response>;

/** Anything that can supply assignments. A Canvas API version can replace the feed here. */
export interface SyncSource {
  fetchDrafts(): Promise<AssignmentDraft[]>;
}

export function normalizeFeedUrl(input: string): string {
  const url = input.trim().replace(/^webcal:/i, "https:");
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(url);
  if (!URL.canParse(url) || (!/^https:/i.test(url) && !isLocal)) {
    throw new Error("Use the full feed link from Canvas. It starts with https:// or webcal://.");
  }
  return url;
}

// Messages are written here instead of passed through, because network errors can include the private link.
function canvasFeed(url: string, get: Get): SyncSource {
  return {
    async fetchDrafts() {
      const response = await get(url).catch(() => {
        throw new Error("Could not reach Canvas. Check your connection and try again.");
      });
      if (!response.ok) throw new Error(`Canvas refused the feed link (${response.status}). Copy a new one from Canvas.`);
      const body = await response.text();
      try {
        return parseCanvasIcs(body);
      } catch {
        throw new Error("That link did not return a calendar feed. Copy it again from Canvas > Calendar > Calendar Feed.");
      }
    },
  };
}

async function run(db: Db, get: Get): Promise<SyncResult | null> {
  const url = await getSetting(db, "canvas_ics_url");
  if (!url) return null;
  const drafts = await canvasFeed(url, get).fetchDrafts();
  const result = await applyDrafts(db, "canvas", drafts);
  await setSetting(db, "last_synced_at", new Date().toISOString());
  return result;
}

let running: Promise<SyncResult | null> | undefined;

/** Syncs the saved feed, or returns null if there is none. Calls made during a sync share it. */
export function syncCanvas(db: Db, get: Get): Promise<SyncResult | null> {
  running ??= run(db, get).finally(() => {
    running = undefined;
  });
  return running;
}
