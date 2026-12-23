import type { Tone } from "../../study/types";

/** Drawing colors for light and dark. Neighbours in blue, amber, purple, green stay apart for color-blind readers. */
export const COLORS: Record<Tone, string> = {
  ink: "var(--color-ink)",
  muted: "var(--color-muted)",
  accent: "var(--color-accent)",
  blue: "light-dark(#2f6fd6, #5b93ea)",
  amber: "light-dark(#c2700a, #c07f28)",
  purple: "light-dark(#7a55c7, #9a7be0)",
  green: "light-dark(#1a8a5f, #35a878)",
  red: "light-dark(#d03b3b, #e86666)",
  teal: "light-dark(#118a80, #2fa79b)",
  none: "none",
};
