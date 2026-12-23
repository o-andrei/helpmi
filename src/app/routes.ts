export const NAV_ITEMS = [
  { screen: "today", label: "Today" },
  { screen: "calendar", label: "Calendar" },
  { screen: "courses", label: "Courses" },
  { screen: "exams", label: "Study" },
  { screen: "add", label: "Add" },
  { screen: "settings", label: "Settings" },
] as const;

export type NavScreen = (typeof NAV_ITEMS)[number]["screen"];
export type Route = { screen: NavScreen; part?: "account" } | { screen: "course"; courseId: string } | { screen: "exam"; examId: string };
export type Go = (route: Route) => void;

/** The sidebar item to highlight for a route. */
export function navScreenOf(route: Route): NavScreen {
  if (route.screen === "course") return "courses";
  if (route.screen === "exam") return "exams";
  return route.screen;
}
