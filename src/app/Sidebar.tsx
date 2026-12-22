import { NAV_ITEMS, type NavItem } from "./routes";

type Props = { current: NavItem; onSelect: (item: NavItem) => void };

export function Sidebar({ current, onSelect }: Props) {
  return (
    <nav aria-label="Main" className="flex w-60 shrink-0 flex-col gap-1 border-r border-line bg-sidebar p-4">
      <p className="px-3 pt-2 pb-5 text-lg font-semibold">Helpmi</p>
      {NAV_ITEMS.map((item) => (
        <button
          key={item.screen}
          type="button"
          aria-current={item === current ? "page" : undefined}
          onClick={() => onSelect(item)}
          className="rounded-lg px-3 py-2 text-left text-[15px] text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink aria-[current=page]:bg-selected aria-[current=page]:font-medium aria-[current=page]:text-ink"
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
