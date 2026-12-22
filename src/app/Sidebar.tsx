import { NavIcon } from "./NavIcon";
import { type Go, NAV_ITEMS, type NavScreen } from "./routes";

type Props = { current: NavScreen; go: Go };

export function Sidebar({ current, go }: Props) {
  return (
    <nav aria-label="Main" className="flex w-60 shrink-0 flex-col gap-1 border-r border-line bg-surface px-4 pt-6">
      <div className="mb-6 flex items-center gap-2.5 px-3">
        <span aria-hidden="true" className="grid size-7.5 place-items-center rounded-lg bg-accent text-[17px] font-bold text-white">
          H
        </span>
        <span className="text-[19px] font-bold tracking-tight">Helpmi</span>
      </div>
      {NAV_ITEMS.map((item) => (
        <button
          key={item.screen}
          type="button"
          aria-current={item.screen === current ? "page" : undefined}
          onClick={() => go({ screen: item.screen })}
          className="flex h-11 items-center gap-3 rounded-[10px] px-4 text-[15px] font-medium text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent"
        >
          <NavIcon screen={item.screen} />
          {item.label}
        </button>
      ))}
    </nav>
  );
}
