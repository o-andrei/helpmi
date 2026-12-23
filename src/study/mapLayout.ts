import type { ConceptMap, Idea } from "./types";

export const CARD_HEIGHT = 56;
const GAP = 8;
const HEADING = 28;
const BETWEEN = 24;

export interface Branch {
  /** Empty when the map has no branches of its own. */
  name: string;
  side: "left" | "right";
  top: number;
  height: number;
  ideas: { idea: Idea; top: number }[];
}
export interface MapLayout {
  center: Idea | null;
  branches: Branch[];
  height: number;
}

function centerOf({ nodes, links }: ConceptMap): Idea | undefined {
  if (nodes.some((n) => n.group)) {
    const main = nodes.find((n) => !n.group);
    if (main) return main;
  }
  const degree = (id: string) => links.filter((l) => l.from === id || l.to === id).length;
  return nodes.reduce<Idea | undefined>((best, n) => (!best || degree(n.id) > degree(best.id) ? n : best), undefined);
}

/** Without named branches, everything belongs to the neighbor of the main idea it is closest to. */
function byLinks({ links }: ConceptMap, center: Idea, others: Idea[]): { name: string; ideas: Idea[] }[] {
  const rootOf = new Map<string, string>();
  const queue = [center.id];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const l of links) {
      const next = l.from === id ? l.to : l.to === id ? l.from : null;
      if (next === null || next === center.id || rootOf.has(next)) continue;
      rootOf.set(next, rootOf.get(id) ?? next);
      queue.push(next);
    }
  }
  const roots = [...new Set([...rootOf.values(), ""])];
  return roots.map((root) => ({ name: "", ideas: others.filter((n) => (rootOf.get(n.id) ?? "") === root) })).filter((b) => b.ideas.length);
}

/** The main idea in the middle and its branches in a column on each side, so nothing overlaps however large the map is. */
export function layOut(map: ConceptMap): MapLayout {
  const center = centerOf(map);
  if (!center) return { center: null, branches: [], height: 0 };
  const others = map.nodes.filter((n) => n.id !== center.id);
  const names = [...new Set(others.map((n) => n.group))];
  const groups = names.some(Boolean) ? names.map((name) => ({ name: name || "Other", ideas: others.filter((n) => n.group === name) })) : byLinks(map, center, others);

  const ends = { left: 0, right: 0 };
  const branches = groups.map(({ name, ideas }): Branch => {
    const side = ends.left < ends.right ? "left" : ends.right < ends.left ? "right" : "left";
    const top = ends[side];
    const start = top + (name ? HEADING : 0);
    const height = start - top + ideas.length * (CARD_HEIGHT + GAP) - GAP;
    ends[side] = top + height + BETWEEN;
    return { name, side, top, height, ideas: ideas.map((idea, i) => ({ idea, top: start + i * (CARD_HEIGHT + GAP) })) };
  });
  const height = Math.max(ends.left, ends.right, CARD_HEIGHT + BETWEEN) - BETWEEN;
  // The shorter side sits in the middle of the longer one.
  const shift = { left: (height - Math.max(0, ends.left - BETWEEN)) / 2, right: (height - Math.max(0, ends.right - BETWEEN)) / 2 };
  return { center, height, branches: branches.map((b) => ({ ...b, top: b.top + shift[b.side], ideas: b.ideas.map((i) => ({ ...i, top: i.top + shift[b.side] })) })) };
}
