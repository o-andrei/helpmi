import logo from "../assets/logo.svg";
import { listSessions } from "../db/sessions";
import { ago } from "../domain/ago";
import { toLocalDate } from "../domain/due";
import { currentStreak } from "../domain/streak";
import { useAccount } from "./account";
import { FocusTimer } from "./FocusTimer";
import { NavIcon } from "./NavIcon";
import { type Go, NAV_ITEMS, type NavScreen } from "./routes";
import { useQuery } from "./store";
import { useNow } from "./useNow";

type Props = { current: NavScreen; go: Go; onSync: () => Promise<void> };

const rowClass = "flex w-full items-center gap-3 rounded-md px-3 text-[15px] font-medium text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-accent";

function Streak() {
  const sessions = useQuery(listSessions) ?? [];
  const streak = currentStreak(
    sessions.map((s) => s.date),
    toLocalDate(new Date()),
  );
  return (
    <div className="border-t border-line px-3 pt-4 pb-6">
      <p className="text-[13px] font-medium text-muted">{streak} day streak</p>
      <div aria-hidden="true" className="mt-2.5 flex gap-1.5">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className={`size-2 rounded-full ${i < streak ? "bg-accent" : "bg-line"}`} />
        ))}
      </div>
    </div>
  );
}

function SyncButton({ go, onSync }: Pick<Props, "go" | "onSync">) {
  const { email, syncing, error, syncedAt } = useAccount();
  const now = useNow();
  const status = syncing ? "Syncing…" : error ? "Not synced. See Settings" : syncedAt ? `Synced ${ago(new Date(syncedAt), now)}` : "Not synced yet";
  return (
    <button type="button" disabled={syncing} onClick={() => (email ? void onSync() : go({ screen: "settings", part: "account" }))} className={`${rowClass} mb-3 min-h-9 py-1 text-left`}>
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 8.5A6.3 6.3 0 0 1 15.5 7M16 11.5A6.3 6.3 0 0 1 4.5 13M15.8 3.8V7h-3.2M4.2 16.2V13h3.2" />
      </svg>
      <span>
        {email ? "Sync" : "Sign in to sync"}
        {email && <span className={`block text-[13px] leading-4 font-normal ${error && !syncing ? "text-danger" : ""}`}>{status}</span>}
      </span>
    </button>
  );
}

export function Sidebar({ current, go, onSync }: Props) {
  return (
    <nav aria-label="Main" className="flex w-60 shrink-0 flex-col gap-1 border-r border-line bg-surface px-4 pt-6">
      <div className="mb-6 flex items-center gap-2.5 px-3">
        <img src={logo} alt="" className="size-8" />
        <span className="text-lg font-semibold">Helpmi</span>
      </div>
      {NAV_ITEMS.map((item) => (
        <button
          key={item.screen}
          type="button"
          aria-current={item.screen === current ? "page" : undefined}
          onClick={() => go({ screen: item.screen })}
          className="flex h-9 items-center gap-3 rounded-md px-3 text-[15px] font-medium text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent"
        >
          <NavIcon screen={item.screen} />
          {item.label}
        </button>
      ))}
      <div className="mt-auto">
        <SyncButton go={go} onSync={onSync} />
        <FocusTimer />
        <Streak />
      </div>
    </nav>
  );
}
