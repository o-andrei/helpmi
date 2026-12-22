import { expect, test } from "vitest";
import { ago } from "./ago";

const now = new Date("2026-01-05T12:00:00Z");
test.each([
  ["2026-01-05T11:59:30Z", "just now"],
  ["2026-01-05T11:59:00Z", "1 minute ago"],
  ["2026-01-05T11:58:00Z", "2 minutes ago"],
  ["2026-01-05T09:00:00Z", "3 hours ago"],
  ["2026-01-04T12:00:00Z", "1 day ago"],
])("%s is %s", (then, text) => expect(ago(new Date(then), now)).toBe(text));
