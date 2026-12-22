import { useState } from "react";
import { PageHeader } from "../components/ui";
import type { Db } from "../db/db";
import { Add } from "../screens/Add";
import { Calendar } from "../screens/Calendar";
import { CourseDetail } from "../screens/CourseDetail";
import { Courses } from "../screens/Courses";
import { Today } from "../screens/Today";
import { ErrorBoundary } from "./ErrorBoundary";
import { type Go, navScreenOf, type Route } from "./routes";
import { Sidebar } from "./Sidebar";
import { StoreProvider } from "./store";

function Screen({ route, go }: { route: Route; go: Go }) {
  switch (route.screen) {
    case "today":
      return <Today go={go} />;
    case "calendar":
      return <Calendar />;
    case "courses":
      return <Courses go={go} />;
    case "course":
      return <CourseDetail key={route.courseId} courseId={route.courseId} go={go} />;
    case "add":
      return <Add />;
    case "exams":
    case "exam":
      return <PageHeader title="Exam prep" />;
    case "settings":
      return <PageHeader title="Settings" />;
  }
}

export function App({ db }: { db: Db }) {
  const [route, go] = useState<Route>({ screen: "today" });
  return (
    <ErrorBoundary>
      <StoreProvider db={db}>
        <div className="flex h-screen">
          <Sidebar current={navScreenOf(route)} go={go} />
          <main className="flex-1 overflow-y-auto p-9">
            <Screen route={route} go={go} />
          </main>
        </div>
      </StoreProvider>
    </ErrorBoundary>
  );
}
