export const NAV_ITEMS = [
  { screen: "today", label: "Today" },
  { screen: "calendar", label: "Calendar" },
  { screen: "courses", label: "Courses" },
  { screen: "exams", label: "Exams" },
  { screen: "add", label: "Add" },
  { screen: "settings", label: "Settings" },
] as const;

export type NavItem = (typeof NAV_ITEMS)[number];
