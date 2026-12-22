import type { NavItem } from "./routes";

const PATHS: Record<NavItem["screen"], string> = {
  today: "M1 9l9-8 9 8M3 7.5V18a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7.5",
  calendar: "M2 3.5h16a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1zM1 8h18M6 1v4.5M14 1v4.5",
  courses: "M17 14.5H4.25a2 2 0 0 0 0 4H17v-16a1 1 0 0 0-1-1H3.25a1 1 0 0 0-1 1v14",
  exams: "M11.5 1H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V6.5zM11.5 1v5.5H17M6.5 12.5l2 2 4-4",
  add: "M10 2.5v15M2.5 10h15",
  settings:
    "M13 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM10 1v2.5M10 16.5V19M1 10h2.5M16.5 10H19M3.2 3.2l1.8 1.8M15 15l1.8 1.8M16.8 3.2L15 5M5 15l-1.8 1.8",
};

export function NavIcon({ screen }: { screen: NavItem["screen"] }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[screen]} />
    </svg>
  );
}
