import { useState } from "react";
import { NAV_ITEMS, type NavItem } from "./routes";
import { Sidebar } from "./Sidebar";

export function App() {
  const [current, setCurrent] = useState<NavItem>(NAV_ITEMS[0]);

  return (
    <div className="flex h-screen">
      <Sidebar current={current} onSelect={setCurrent} />
      <main className="flex-1 overflow-y-auto p-9">
        <h1 className="text-[26px] leading-[31px] font-bold tracking-tight">{current.label}</h1>
        <p className="mt-1 text-[15px] text-muted">Nothing here yet.</p>
      </main>
    </div>
  );
}
