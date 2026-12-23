import { expect, test } from "vitest";
import { compile, compileText, inOrder, type Value } from "./expr";

const run = (source: string, values: Record<string, Value> = {}) => {
  const scope = new Map(Object.entries(values));
  return compile(source, new Set(scope.keys()))(scope);
};

test.each<[string, Value]>([
  ["1 + 2 * 3", 7],
  ["(1 + 2) * 3", 9],
  ["10 - 4 - 3", 3],
  ["2 ^ 3 ^ 2", 512],
  ["-2 ^ 2", -4],
  ["2 ^ -1", 0.5],
  ["2 ** 3", 8],
  ["7 % 4", 3],
  ["1.5e3", 1500],
  ["sqrt(16) + max(1, 2, 3)", 7],
  ["round(3.14159, 2)", 3.14],
  ["log(1000)", 3],
  ["choose(5, 2)", 10],
  ["cos(pi)", -1],
  ["3 > 2 and not (1 > 2)", 1],
  ["0.1 + 0.2 == 0.3", 1],
  ['5 > 7 ? "acid" : "base"', "base"],
  ["if(1, 2, 3)", 2],
])("%s", (source, expected) => {
  expect(run(source)).toBe(expected);
});
test("reads the variables it is given, which win over constants", () => {
  expect(run("m * a", { m: 2, a: 9.8 })).toBeCloseTo(19.6);
  expect(run("e", { e: 5 })).toBe(5);
});
test.each([["a +"], ["(1"], ["1 2"], ["nope"], ["nope(1)"], ["constructor"], ["a.b"], ["a[0]"], ["x = 1"], ["toString()"], ["1; 2"], [""], ["(".repeat(200)], ["-".repeat(200) + "1"]])(
  "refuses %s",
  (source) => {
    expect(() => run(source, { a: 1 })).toThrow();
  },
);
test("sorts formulas so each comes after what it needs", () => {
  const { ready, stuck } = inOrder(
    [
      { id: "f", formula: "m * a" },
      { id: "a", formula: "v / t" },
      { id: "loop", formula: "loop + 1" },
    ],
    ["m", "v", "t"],
  );
  expect(ready.map((f) => f.id)).toEqual(["a", "f"]);
  expect(stuck.map((f) => f.id)).toEqual(["loop"]);
});
test("fills formulas into text", () => {
  const text = (source: string) => compileText(source, new Set(["x"]))(new Map([["x", 2 / 3]]));
  expect(text("x is {{x|2}}, or {{x}}")).toBe("x is 0.67, or 0.6667");
  expect(text("{{x > 1 || x < 0 ? 'out' : 'in'}}")).toBe("in");
  expect(text("{{1/0}} {{x * 1e12}}")).toBe("∞ 6.667 × 10^{11}");
  expect(() => text("{{y}}")).toThrow("not defined");
});
