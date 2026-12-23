import { useCallback, useEffect, useState } from "react";
import type { Db } from "../db/db";
import { getSettings } from "../db/settings";
import { Add } from "../screens/Add";
import { Calendar } from "../screens/Calendar";
import { CourseDetail } from "../screens/CourseDetail";
import { Courses } from "../screens/Courses";
import { ExamDetail } from "../screens/ExamDetail";
import { Exams } from "../screens/Exams";
import { Settings } from "../screens/Settings";
import { Today } from "../screens/Today";
import { AccountProvider, useAccount } from "./account";
import { ErrorBoundary } from "./ErrorBoundary";
import { type Go, navScreenOf, type Route } from "./routes";
import { Sidebar } from "./Sidebar";
import { StoreProvider, useQuery } from "./store";
import { SyncProvider, useSync } from "./sync";

function Screen({ route, go }: { route: Route; go: Go }) {
  switch (route.screen) {
    case "today":
      return <Today go={go} />;
    case "calendar":
      return <Calendar go={go} />;
    case "courses":
      return <Courses go={go} />;
    case "course":
      return <CourseDetail key={route.courseId} courseId={route.courseId} go={go} />;
    case "add":
      return <Add />;
    case "exams":
      return <Exams go={go} />;
    case "exam":
      return <ExamDetail key={route.examId} examId={route.examId} go={go} />;
    case "settings":
      return <Settings route={route} />;
  }
}

function Shell() {
  const [route, go] = useState<Route>({ screen: "today" });
  const { sync: syncCanvas } = useSync();
  const { sync: syncAccount, email } = useAccount();
  const sync = useCallback(async () => {
    await syncCanvas();
    if (email) await syncAccount();
  }, [syncCanvas, syncAccount, email]);
  const theme = useQuery(getSettings)?.theme;

  useEffect(() => {
    // Without the attribute, the app follows the system.
    if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  }, [theme]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "n" && key !== "s") return;
      event.preventDefault();
      if (key === "s") void sync();
      // Leaving a screen would discard what is typed in an open dialog.
      else if (!document.querySelector("dialog[open]")) go({ screen: "add" });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sync]);

  return (
    <div className="flex h-screen">
      <Sidebar current={navScreenOf(route)} go={go} onSync={sync} />
      <main className="flex-1 overflow-y-auto p-9">
        <Screen route={route} go={go} />
      </main>
    </div>
  );
}

export function App({ db }: { db: Db }) {
  return (
    <ErrorBoundary>
      <StoreProvider db={db}>
        <SyncProvider>
          <AccountProvider>
            <Shell />
          </AccountProvider>
        </SyncProvider>
      </StoreProvider>
    </ErrorBoundary>
  );
}
