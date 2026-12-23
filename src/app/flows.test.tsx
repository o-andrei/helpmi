import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { copyText } from "../clipboard";
import { listAssignments, saveAssignment } from "../db/assignments";
import { listCourses, saveCourse } from "../db/courses";
import type { Db } from "../db/db";
import { listEvents, saveEvent, setSkippedDates } from "../db/events";
import { listExams, saveExam, updateStudySet } from "../db/exams";
import { listReviews } from "../db/reviews";
import { listSessions, logSession } from "../db/sessions";
import { getSettings, setSetting } from "../db/settings";
import { openTestDb } from "../db/testDb";
import { openBrowser } from "../ai/browserSignIn";
import * as chatGpt from "../ai/chatGpt";
import { http } from "../http";
import { saveTextFile } from "../files/saveFile";
import { MAP_EXAMPLE } from "../study/prompts";
import { readSet } from "../study/read";
import { readWritten } from "../study/write";
import { App } from "./App";

vi.mock("../clipboard", () => ({ copyText: vi.fn(async () => {}) }));
vi.mock("../http", () => ({ http: vi.fn() }));
vi.mock("../ai/browserSignIn", async (original) => ({ ...(await original<object>()), openBrowser: vi.fn(), cancelSignIn: vi.fn() }));
vi.mock("../files/saveFile", () => ({ saveTextFile: vi.fn(async () => true) }));

let db: Db;
const user = userEvent.setup();
const FEED = "https://canvas.example.edu/feeds/calendars/user_1.ics";
const ICS = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:event-assignment-1\nDTSTART;VALUE=DATE:20260106\nSUMMARY:HW 3 [BIO 101]\nEND:VEVENT\nEND:VCALENDAR";
const bio101 = { name: "Biology", code: "BIO 101", color: "#3b82f6" };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 0, 5, 9) });
  vi.mocked(http).mockReset();
  db = await openTestDb();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

const nav = (name: string) => user.click(within(screen.getByRole("navigation")).getByRole("button", { name }));
const click = async (name: string | RegExp) => user.click(await screen.findByRole("button", { name }));
const start = () => render(<App db={db} />);
const aiSays = (value: unknown) =>
  vi.mocked(http).mockImplementation(async () => Response.json({ choices: [{ message: { content: JSON.stringify(value) }, finish_reason: "stop" }] }));
const setUpAi = async () => {
  await setSetting(db, "ai_api_key", "sk-test");
  await setSetting(db, "ai_model", "m");
};

test("pasting a Canvas link and syncing imports assignments", async () => {
  vi.mocked(http).mockImplementation(async () => new Response(ICS));
  start();
  await nav("Settings");
  await user.type(await screen.findByLabelText("Calendar feed link"), FEED);
  await click("Sync now");
  expect(await screen.findByText(/1 new, 0 updated/)).toBeVisible();
  expect(await listAssignments(db)).toMatchObject([{ title: "HW 3", source: "canvas" }]);
});

test("a saved feed syncs when the app opens, and a failure shows on Today", async () => {
  await setSetting(db, "canvas_ics_url", FEED);
  vi.mocked(http).mockImplementation(async () => new Response("", { status: 404 }));
  start();
  expect(await screen.findByRole("alert")).toHaveTextContent("Canvas refused the feed link");
});

test("the theme choice is applied and kept", async () => {
  start();
  await nav("Settings");
  await click("Dark");
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
  expect((await getSettings(db)).theme).toBe("dark");
});

test("changing AI provider clears the old key", async () => {
  await setUpAi();
  start();
  await nav("Settings");
  await user.selectOptions(await screen.findByLabelText("Provider"), "Google Gemini");
  await waitFor(async () => expect(await getSettings(db)).toMatchObject({ ai_base_url: "https://generativelanguage.googleapis.com/v1beta/openai", ai_api_key: "", ai_model: "" }));
});

test("syllabus items are saved only after confirming, and only the ticked ones", async () => {
  await setUpAi();
  const { id } = await saveCourse(db, bio101);
  aiSays([
    { title: "Homework 4", due_date: "2026-01-20", due_time: "23:59", course: "BIO 101", weight: 5 },
    { title: "Midterm 1", due_date: "2026-01-28" },
  ]);
  start();
  await nav("Add");
  await click("From syllabus");
  await user.type(screen.getByLabelText("Syllabus text"), "HW 4 due Jan 20");
  await click("Extract assignments");
  await user.click(await screen.findByRole("checkbox", { name: "Include Midterm 1" }));
  expect(await listAssignments(db)).toEqual([]);
  await user.type(screen.getByDisplayValue("Homework 4"), "b");
  await click("Add this 1");
  expect(await screen.findByText("Added 1 item.")).toBeVisible();
  expect(await listAssignments(db)).toMatchObject([{ title: "Homework 4b", courseId: id, weight: 5, source: "ai", dueAt: "2026-01-21T07:59:00Z" }]);
});

test("AI features without a key point to Settings", async () => {
  start();
  await nav("Add");
  await user.type(await screen.findByLabelText("Describe it"), "Quiz Friday");
  await click("Read it");
  expect(await screen.findByRole("alert")).toHaveTextContent("Settings");
  expect(http).not.toHaveBeenCalled();
});

test("one sentence becomes one weekly event, confirmed first and shown on the calendar", async () => {
  await setUpAi();
  await saveCourse(db, bio101);
  aiSays({ items: [{ type: "event", title: "Lecture", course: "BIO 101", days: ["Mon", "Wed", "Fri"], start_time: "10:15", end_time: "11:05" }] });
  start();
  await nav("Add");
  await user.type(await screen.findByLabelText("Describe it"), "BIO 101 lecture MWF 10:15-11:05");
  await click("Read it");
  await click("Add this 1");
  expect(await screen.findByRole("alert")).toHaveTextContent("Add a first and last date");
  await user.type(screen.getByLabelText("First date"), "2026-01-05");
  await user.type(screen.getByLabelText("Last date"), "2026-03-13");
  await click("Add this 1");
  expect(await screen.findByText("Added 1 item.")).toBeVisible();
  expect(await listEvents(db)).toMatchObject([{ title: "Lecture", days: [1, 3, 5] }]);
  await nav("Calendar");
  expect(await screen.findAllByRole("button", { name: /Lecture/ })).toHaveLength(12);
});

test("if one item in a batch fails, the ones already saved are not added twice", async () => {
  await setUpAi();
  aiSays({ items: [{ type: "exam", title: "Final", date: "2026-03-16" }, { type: "event", title: "Lab" }] });
  start();
  await nav("Add");
  await user.type(await screen.findByLabelText("Describe it"), "x");
  await click("Read it");
  await click("Add these 2");
  expect(await screen.findByRole("alert")).toHaveTextContent("Choose at least one day");
  await user.click(screen.getByRole("checkbox", { name: "Include Lab" }));
  expect(screen.queryByRole("checkbox", { name: "Include Final" })).toBeNull();
  expect(await listExams(db)).toHaveLength(1);
});

test("a weekly event can be edited and deleted from the calendar", async () => {
  await saveEvent(db, { courseId: null, title: "Lab", days: [1], startTime: "10:00", endTime: "11:00", startDate: "2026-01-05", endDate: "2026-01-05" });
  start();
  await nav("Calendar");
  await click(/Lab/);
  await click("Delete");
  await waitFor(async () => expect(await listEvents(db)).toEqual([]));
});

test("logging study updates the streak", async () => {
  await logSession(db, { date: "2026-01-04", courseId: null, minutes: 30, learned: "x", practiced: "" });
  start();
  expect(await screen.findByText("1 day streak")).toBeVisible();
  await user.type(await screen.findByLabelText("What did you learn today?"), "Cell structure");
  await user.type(screen.getByLabelText("Minutes"), "45");
  await click("Log it");
  expect(await screen.findByText("2 day streak")).toBeVisible();
  expect(await listSessions(db)).toHaveLength(2);
});

const newSet = async (name: string) => {
  await nav("Study");
  await click("New study set");
  await user.type(screen.getByLabelText("Name"), name);
  await click("Create");
  // The new set's screen is empty until it has loaded.
  await screen.findByLabelText("The AI's answer");
};
const LESSON = {
  lessons: [
    {
      title: "Growth",
      variables: [{ id: "n", label: "Divisions", type: "slider", min: 0, max: 5, step: 1, value: 1 }],
      formulas: [{ id: "cells", formula: "2 ^ n" }],
      sections: [
        {
          title: "Doubling",
          blocks: [
            { type: "controls", variables: ["n"] },
            { type: "text", text: "There are {{cells}} cells." },
            { type: "plot", x: { label: "Divisions", min: 0, max: 5 }, y: { label: "Cells" }, curves: [{ label: "Cells", y: "2 ^ x" }], points: [{ label: "Now", x: "n", y: "cells" }] },
            { type: "diagram", width: 200, height: 100, shapes: [{ kind: "circle", x: "20 + 30 * i", y: 50, r: 10, repeat: { id: "i", count: "cells" }, label: "Cell", info: "One of {{cells}}" }] },
            { type: "challenge", prompt: "Make 8 cells", goal: "cells == 8", success: "Three divisions do it." },
          ],
        },
      ],
    },
  ],
};

test("a connected AI turns pasted notes and files into practice", async () => {
  await setUpAi();
  aiSays({
    questions: [{ type: "choice", prompt: "Which is right?", topic: "Cells", choices: ["Wrong one", "Right one"], answer: 1, explanation: "Because." }],
    notes: [{ heading: "Cycle", points: ["Cells copy their DNA first"] }],
  });
  start();
  await newSet("Midterm");
  await click("Material");
  const lecture = await screen.findByRole("region", { name: "Lecture & lesson material" });
  await user.click(within(lecture).getByRole("button", { name: "Paste text" }));
  await user.type(within(lecture).getByLabelText("Text to add"), "mitosis divides");
  await user.click(within(lecture).getByRole("button", { name: "Add text" }));
  await user.upload(within(lecture).getByLabelText("Add files"), new File(["meiosis halves"], "b.txt"));
  expect(await within(lecture).findByText("b.txt")).toBeVisible();
  await click("Make practice");
  await click("Add 2 items");
  const sent = JSON.parse(vi.mocked(http).mock.calls[0][1]?.body as string).messages[1].content;
  expect(sent).toContain("mitosis divides");
  expect(sent).toContain("meiosis halves");

  await click("Start practice");
  await click(/Wrong one/);
  await click("Check");
  expect(screen.getByText("Not quite")).toBeVisible();
  expect(screen.getByText("Because.")).toBeVisible();
  // A missed question comes back before the end, but only the first try counts.
  await click("Next");
  await click(/Right one/);
  await click("Check");
  await click("See results");
  expect(await screen.findByText("0 of 1 right")).toBeVisible();
  await click("Add 1 min to study log");
  expect(await screen.findByRole("button", { name: "Added to your study log" })).toBeVisible();
  expect(await listSessions(db)).toMatchObject([{ practiced: "Midterm: 0 of 1 right", minutes: 1 }]);
  expect(await listReviews(db)).toMatchObject([{ right: 0, wrong: 1 }]);
  await click("Done");
  expect(await screen.findByText("0% right")).toBeVisible();
});

test("questions can be written without AI, edited, and taken as a timed test", async () => {
  start();
  await newSet("Quiz 1");
  await click("Write questions");
  await user.click(screen.getByRole("textbox", { name: "Write questions" }));
  await user.paste("Powerhouse of the cell?\n= Mitochondria\n\nThe [[nucleus]] stores DNA\n\nNo answer here");
  expect(screen.getByText(/2 ready, 1 not finished/)).toBeVisible();
  await click("Continue");
  await click("Add 2 items");
  await click("Edit question: Powerhouse of the cell?");
  await user.clear(screen.getByRole("textbox", { name: "Question" }));
  await user.click(screen.getByRole("textbox", { name: "Question" }));
  await user.paste("Powerhouse?\n= Mitochondria");
  await click("Save");
  expect(await screen.findByText("Powerhouse?")).toBeVisible();

  await click("Start test");
  for (let i = 0; i < 2; i++) {
    const blank = screen.queryByLabelText("Blank 1");
    if (blank) await user.type(blank, "Nucleus");
    else await user.type(screen.getByLabelText("Your answer"), "ribosome");
    if (i === 0) await click("Next");
  }
  expect(screen.queryByText("Not quite")).toBeNull();
  await click("Hand in");
  expect(await screen.findByText("1 of 2 right")).toBeVisible();
  expect(http).not.toHaveBeenCalled();
});

test("a pasted lesson redraws as its controls change", async () => {
  start();
  await newSet("Growth unit");
  await click("Copy lesson prompt");
  await waitFor(() => expect(copyText).toHaveBeenCalledWith(expect.stringContaining("Growth unit")));
  await user.click(screen.getByLabelText("The AI's answer"));
  await user.paste("Here you go:\n```json\n" + JSON.stringify(LESSON) + "\n```");
  await click("Read answer");
  await click("Add 1 item");
  await click("Open Growth");
  expect(await screen.findByText("There are 2 cells.")).toBeVisible();
  expect(document.querySelectorAll('[role="button"] circle')).toHaveLength(2);
  fireEvent.change(screen.getByRole("slider", { name: "Divisions" }), { target: { value: "3" } });
  expect(screen.getByText("There are 8 cells.")).toBeVisible();
  expect(document.querySelectorAll('[role="button"] circle')).toHaveLength(8);
  expect(screen.getByText("Three divisions do it.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Cell" }));
  expect(screen.getByText("One of 8")).toBeVisible();
  await click("Reset values");
  expect(screen.getByText("There are 2 cells.")).toBeVisible();
});

test("an answer that is not usable says so", async () => {
  start();
  await newSet("Empty");
  await user.type(screen.getByLabelText("The AI's answer"), "Sorry, I cannot do that");
  await click("Read answer");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a concept map is built by hand and then quizzes", async () => {
  start();
  await newSet("Map");
  await click("Map");
  for (const idea of ["Glucose", "Energy"]) {
    await user.type(await screen.findByLabelText("New idea"), idea);
    await click("Add idea");
    await screen.findByRole("heading", { name: idea });
  }
  await user.selectOptions(screen.getByLabelText("Link to"), "Glucose");
  await user.type(screen.getByLabelText("How they are linked"), "comes from");
  await click("Add link");
  expect(await screen.findByText("Energy comes from Glucose")).toBeVisible();
  await click("Quiz me");
  expect(screen.queryByText("Glucose")).toBeNull();
  await click("I don’t know");
  await click("I don’t know");
  expect(screen.getByText("0 of 2 right")).toBeVisible();
});

test("the focus timer keeps running on other screens and ends in the study log", async () => {
  start();
  await click("Focus");
  await nav("Courses");
  vi.setSystemTime(new Date(2026, 0, 5, 9, 26));
  expect(await screen.findByText("25 min done")).toBeVisible();
  await click("Log it");
  await user.type(screen.getByLabelText("What did you work on?"), "Chapter 3");
  await click("Add to study log");
  await waitFor(async () => expect(await listSessions(db)).toMatchObject([{ practiced: "Chapter 3", minutes: 25 }]));
  expect(await screen.findByRole("button", { name: "Focus" })).toBeVisible();
});

test("Today lists what there is to practice", async () => {
  const id = await saveExam(db, { name: "Midterm", courseId: null, examDate: "2026-01-10" });
  await updateStudySet(db, id, () => readWritten("One?\n= 1\n\nTwo?\n= 2").set);
  start();
  expect(await screen.findByText("Exam in 5 days · 1 new")).toBeVisible();
  await click("Practice Midterm");
  expect(await screen.findByRole("heading", { level: 1, name: "Midterm" })).toBeVisible();
});

test("an unreadable file explains itself and the others still load", async () => {
  await saveExam(db, { name: "Final", courseId: null, examDate: null });
  start();
  await nav("Study");
  await click(/Final/);
  await click("Material");
  const practice = await screen.findByRole("region", { name: "Practice exams" });
  await user.upload(within(practice).getByLabelText("Add files"), [new File(["junk"], "bad.docx"), new File(["ok"], "good.txt")]);
  expect(await screen.findByRole("alert")).toHaveTextContent("bad.docx could not be opened");
  expect(await within(practice).findByText("good.txt")).toBeVisible();
});

test("shortcuts open Add and sync", async () => {
  await setSetting(db, "canvas_ics_url", FEED);
  vi.mocked(http).mockImplementation(async () => new Response(ICS));
  start();
  await waitFor(() => expect(http).toHaveBeenCalledTimes(1));
  await user.keyboard("{Control>}n{/Control}");
  expect(await screen.findByRole("heading", { level: 1, name: "Add" })).toBeVisible();
  await user.keyboard("{Meta>}s{/Meta}");
  await waitFor(() => expect(http).toHaveBeenCalledTimes(2));
});

test("export writes a file, and importing one back shows its data", async () => {
  await saveAssignment(db, { courseId: null, title: "Moved over", description: "", dueAt: "2026-01-05", weight: null });
  const first = start();
  await nav("Settings");
  await click("Export settings");
  await waitFor(() => expect(saveTextFile).toHaveBeenCalled());
  const [name, text] = vi.mocked(saveTextFile).mock.calls[0];
  expect(name).toBe("helpmi-2026-01-05.helpmi");
  first.unmount();
  db = await openTestDb();
  start();
  await nav("Settings");
  await user.upload(await screen.findByLabelText("Import settings"), new File([text], name));
  await click("Merge");
  expect(await screen.findByText("Imported 1 item.")).toBeVisible();
  await nav("Today");
  expect(await screen.findByText("Moved over")).toBeVisible();
});

test("a key never follows an edited address to another server", async () => {
  await setUpAi();
  await setSetting(db, "ai_base_url", "https://one.example/v1");
  start();
  await nav("Settings");
  const address = await screen.findByLabelText("Address");
  await user.type(address, "beta");
  await waitFor(async () => expect(await getSettings(db)).toMatchObject({ ai_base_url: "https://one.example/v1beta", ai_api_key: "sk-test" }));
  await user.clear(address);
  await waitFor(async () => expect(await getSettings(db)).toMatchObject({ ai_base_url: "", ai_api_key: "", ai_model: "" }));
});

test("the prompt can be copied, and any AI's answer adds new courses with their items", async () => {
  await saveCourse(db, bio101);
  start();
  await nav("Add");
  await click("Any AI app");
  await click("Copy prompt");
  expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();
  expect(copyText).toHaveBeenCalledWith(expect.stringContaining('"assignments"'));

  await user.click(screen.getByLabelText("The AI's answer"));
  await user.paste(
    JSON.stringify({
      courses: [{ name: "Biology", code: "BIO 101" }, { name: "World History", code: "HIST 210" }],
      assignments: [{ title: "Essay", course: "HIST 210", due_date: "2026-01-20" }, { title: "Lab", course: "BIO 101", due_date: "2026-01-21" }],
    }),
  );
  await click("Read answer");
  // BIO 101 is already here, so only the new course is offered.
  expect(await screen.findByDisplayValue("World History")).toBeVisible();
  expect(screen.queryByDisplayValue("Biology")).toBeNull();
  await click("Add these 3");
  expect(await screen.findByText("Added 3 items.")).toBeVisible();
  const courses = await listCourses(db);
  expect(courses.map((c) => c.code)).toEqual(["BIO 101", "HIST 210"]);
  expect(await listAssignments(db)).toMatchObject([
    { title: "Essay", courseId: courses[1].id },
    { title: "Lab", courseId: courses[0].id },
  ]);
  expect(http).not.toHaveBeenCalled();
});

test("leaving out a new course keeps its items without a course", async () => {
  start();
  await nav("Add");
  await click("Any AI app");
  await user.click(await screen.findByLabelText("The AI's answer"));
  await user.paste(JSON.stringify({ courses: [{ name: "World History", code: "HIST 210" }], exams: [{ title: "Final", course: "HIST 210", date: "2026-03-16" }] }));
  await click("Read answer");
  await user.click(await screen.findByRole("checkbox", { name: "Include World History" }));
  await click("Add this 1");
  await waitFor(async () => expect(await listExams(db)).toMatchObject([{ name: "Final", courseId: null }]));
  expect(await listCourses(db)).toEqual([]);
});

test("a course that was saved stays linked when a later item needs fixing", async () => {
  start();
  await nav("Add");
  await click("Any AI app");
  await user.click(screen.getByLabelText("The AI's answer"));
  await user.paste(JSON.stringify({ courses: [{ name: "World History", code: "HIST 210" }], events: [{ title: "Lecture", course: "HIST 210", start_time: "10:00", end_time: "11:00", start_date: "2026-01-05", end_date: "2026-03-13" }] }));
  await click("Read answer");
  await click("Add these 2");
  expect(await screen.findByRole("alert")).toHaveTextContent("Choose at least one day");
  await click("Monday");
  await click("Add this 1");
  const [course] = await waitFor(async () => {
    expect(await listEvents(db)).toHaveLength(1);
    return listCourses(db);
  });
  expect(await listEvents(db)).toMatchObject([{ title: "Lecture", courseId: course.id }]);
});

test("connecting OpenRouter needs no key or model choice", async () => {
  vi.mocked(openBrowser).mockImplementation(async (url) => ({ port: 1, query: `code=c&state=${new URL(url).searchParams.get("state")}` }));
  vi.mocked(http).mockImplementation(async () => Response.json({ key: "sk-or-1" }));
  start();
  await nav("Settings");
  await click("Connect OpenRouter");
  expect(await screen.findByText(/Connected to OpenRouter/)).toBeVisible();
  expect(await getSettings(db)).toMatchObject({ ai_base_url: "https://openrouter.ai/api/v1", ai_api_key: "sk-or-1", ai_model: "openrouter/free" });
  await click("Disconnect");
  await waitFor(async () => expect(await getSettings(db)).toMatchObject({ ai_api_key: "", ai_model: "" }));
  expect(await screen.findByRole("button", { name: "Connect OpenRouter" })).toBeVisible();
});

test("a sign-in that fails explains itself and can be tried again", async () => {
  // The native side rejects with plain text.
  vi.mocked(openBrowser).mockRejectedValue("Sign-in took too long. Try again.");
  start();
  await nav("Settings");
  await click("Connect OpenRouter");
  expect(await screen.findByRole("alert")).toHaveTextContent("took too long");
  expect(screen.getByRole("button", { name: "Connect OpenRouter" })).toBeEnabled();
});

test("signing in with ChatGPT picks a model, and reading a note uses the plan", async () => {
  const session = { clientId: "c", subject: "s", email: "student@example.com", accessToken: "at", refreshToken: "rt", expiresAt: Date.now() + 3_600_000 };
  const signIn = vi.spyOn(chatGpt, "signInChatGpt").mockImplementation((d) => setSetting(d, "chatgpt_session", JSON.stringify(session)));
  vi.mocked(http).mockImplementation(async (url) => {
    if (url.endsWith("/models")) return Response.json({ models: [{ slug: "hidden", visibility: "hide" }, { slug: "gpt-x", visibility: "list" }] });
    if (url.endsWith("/revoke")) return new Response("");
    const items = JSON.stringify({ items: [{ type: "exam", title: "Quiz", date: "2026-01-09" }] });
    return new Response(`data: ${JSON.stringify({ type: "response.output_text.delta", delta: items })}\n\ndata: {"type":"response.completed"}\n\n`);
  });
  start();
  await nav("Settings");
  await user.selectOptions(await screen.findByLabelText("Provider"), "ChatGPT plan");
  expect(screen.queryByLabelText("API key")).toBeNull();
  await click("Continue with ChatGPT");
  await click("Got it");
  expect(await screen.findByText(/student@example.com/)).toBeVisible();
  expect(await getSettings(db)).toMatchObject({ ai_base_url: "chatgpt", ai_model: "gpt-x" });

  await nav("Add");
  await user.type(await screen.findByLabelText("Describe it"), "Quiz Friday");
  await click("Read it");
  expect(await screen.findByDisplayValue("Quiz")).toBeVisible();

  await nav("Settings");
  await click("Sign out");
  expect(await screen.findByRole("button", { name: "Use another account" })).toBeVisible();
  expect((await getSettings(db)).chatgpt_session).not.toContain("rt");
  signIn.mockRestore();
});

test("an OpenRouter key can be typed in full, and gets the free model", async () => {
  start();
  await nav("Settings");
  await user.type(await screen.findByLabelText("Or paste an API key"), "sk-or-typed");
  await waitFor(async () => expect(await getSettings(db)).toMatchObject({ ai_api_key: "sk-or-typed", ai_model: "openrouter/free" }));
  expect(screen.getByLabelText("Model")).toHaveValue("openrouter/free");
});

test("a note matches a course in any case, and creates one that is missing", async () => {
  await setUpAi();
  const { id } = await saveCourse(db, bio101);
  aiSays({ items: [{ type: "exam", title: "Quiz", course: "bio101", date: "2026-01-09" }, { type: "exam", title: "Final", course: "hist 210 World History", date: "2026-03-16" }] });
  start();
  await nav("Add");
  await user.type(await screen.findByLabelText("Describe it"), "x");
  await click("Read it");
  expect(await screen.findByDisplayValue("World History")).toBeVisible();
  expect(screen.getByLabelText("Code")).toBeVisible();
  await click("Add these 3");
  await waitFor(async () => expect(await listExams(db)).toHaveLength(2));
  const created = (await listCourses(db)).find((c) => c.code === "HIST 210");
  expect(await listExams(db)).toMatchObject([{ name: "Quiz", courseId: id }, { name: "Final", courseId: created?.id }]);
});

const lecture = { courseId: null, title: "Lecture", days: [1, 3, 5], startTime: "10:15", endTime: "11:05", startDate: "2026-01-05", endDate: "2026-01-16" };
const day = (name: string) => screen.findByRole("group", { name });
const openLecture = async (name: string) => user.click(await within(await day(name)).findByRole("button", { name: /Lecture/ }));

test("one day of a weekly event can be removed, and brought back", async () => {
  await saveEvent(db, lecture);
  start();
  await nav("Calendar");
  await openLecture("Wednesday, January 7");
  await user.click(screen.getByRole("checkbox", { name: "Only this day" }));
  await click("Delete this day");
  await waitFor(async () => expect(within(await day("Wednesday, January 7")).queryByRole("button", { name: /Lecture/ })).toBeNull());
  expect(screen.getAllByRole("button", { name: /Lecture/ })).toHaveLength(5);
  expect(await listEvents(db)).toMatchObject([{ ...lecture, skippedDates: ["2026-01-07"] }]);

  await openLecture("Friday, January 9");
  await click("Restore Wed, Jan 7");
  await waitFor(async () => expect(await listEvents(db)).toMatchObject([{ skippedDates: [] }]));
});

test("changing one day leaves the others alone", async () => {
  await saveEvent(db, lecture);
  start();
  await nav("Calendar");
  await openLecture("Wednesday, January 7");
  await user.click(screen.getByRole("checkbox", { name: "Only this day" }));
  expect(screen.getByLabelText("Date")).toHaveValue("2026-01-07");
  await user.clear(screen.getByLabelText("Date"));
  await user.type(screen.getByLabelText("Date"), "2026-01-08");
  await user.clear(screen.getByLabelText("Starts at"));
  await user.type(screen.getByLabelText("Starts at"), "09:00");
  await click("Save this day");
  await waitFor(async () => expect(await listEvents(db)).toHaveLength(2));
  expect(await listEvents(db)).toMatchObject([
    { title: "Lecture", days: [4], startTime: "09:00", startDate: "2026-01-08", endDate: "2026-01-08", skippedDates: [] },
    { ...lecture, skippedDates: ["2026-01-07"] },
  ]);
  expect(await within(await day("Thursday, January 8")).findByRole("button", { name: /Lecture/ })).toBeVisible();
});

test("editing the whole series keeps its skipped days", async () => {
  const id = await saveEvent(db, lecture);
  await setSkippedDates(db, id, ["2026-01-07"]);
  start();
  await nav("Calendar");
  await openLecture("Friday, January 9");
  await user.type(screen.getByLabelText("Title"), " B");
  await click("Save");
  await waitFor(async () => expect(await listEvents(db)).toMatchObject([{ title: "Lecture B", skippedDates: ["2026-01-07"] }]));
});

const calendar = async () => {
  start();
  await nav("Calendar");
  await day("Wednesday, January 7");
};
const inDay = async (name: string, button: string | RegExp) => within(await day(name)).getByRole("button", { name: button });

test("several items can be chosen and deleted, taking only the chosen days from a series", async () => {
  await saveEvent(db, lecture);
  await saveAssignment(db, { courseId: null, title: "HW 3", description: "", dueAt: "2026-01-07", weight: null });
  await saveAssignment(db, { courseId: null, title: "HW 4", description: "", dueAt: "2026-01-08", weight: null });
  await saveExam(db, { name: "Quiz", courseId: null, examDate: "2026-01-09" });
  await calendar();
  await click("Select");
  // A whole day at once, then one more item.
  await user.click(await inDay("Wednesday, January 7", "Select Wednesday, January 7"));
  await user.click(await inDay("Friday, January 9", /Quiz/));
  expect(screen.getByText("3 selected")).toBeVisible();
  await user.click(await inDay("Wednesday, January 7", /HW 3/));
  expect(screen.getByText("2 selected")).toBeVisible();
  await user.click(await inDay("Wednesday, January 7", /HW 3/));
  await click("Delete");
  expect(await listExams(db)).toHaveLength(1);
  await click("Delete 3 items");
  await waitFor(async () => expect(await listExams(db)).toEqual([]));
  expect((await listAssignments(db)).map((a) => a.title)).toEqual(["HW 4"]);
  expect(await listEvents(db)).toMatchObject([{ skippedDates: ["2026-01-07"] }]);
  expect(await screen.findByRole("button", { name: "Select" })).toBeVisible();
});

test("a whole series can be deleted from one chosen day", async () => {
  await saveEvent(db, lecture);
  await calendar();
  await click("Select");
  await user.click(await inDay("Wednesday, January 7", /Lecture/));
  await click("Delete");
  await user.click(screen.getByRole("checkbox", { name: /every other day/ }));
  await click("Delete 1 item");
  await waitFor(async () => expect(await listEvents(db)).toEqual([]));
});

test("chosen assignments can be marked done", async () => {
  await saveAssignment(db, { courseId: null, title: "HW 3", description: "", dueAt: "2026-01-07", weight: null });
  await calendar();
  await click("Select");
  await user.click(await inDay("Wednesday, January 7", /HW 3/));
  await click("Mark done");
  await waitFor(async () => expect(await listAssignments(db)).toMatchObject([{ status: "done" }]));
});

test("things can be added on a day from the calendar", async () => {
  await calendar();
  await click("Add on Wednesday, January 7");
  expect(screen.getByLabelText("Due date")).toHaveValue("2026-01-07");
  await user.type(screen.getByLabelText("Title"), "Essay");
  await click("Add assignment");
  await waitFor(async () => expect(await listAssignments(db)).toMatchObject([{ title: "Essay", dueAt: "2026-01-07" }]));

  await click("Add on Thursday, January 8");
  await click("Event");
  await user.type(screen.getByLabelText("Title"), "Study group");
  await user.type(screen.getByLabelText("Starts at"), "15:00");
  await user.type(screen.getByLabelText("Ends at"), "16:00");
  await click("Add event");
  await waitFor(async () => expect(await listEvents(db)).toMatchObject([{ title: "Study group", startDate: "2026-01-08", endDate: "2026-01-08" }]));
});

test("courses can be hidden and shown again", async () => {
  const { id } = await saveCourse(db, bio101);
  await saveEvent(db, { ...lecture, courseId: id });
  await saveAssignment(db, { courseId: null, title: "HW 3", description: "", dueAt: "2026-01-07", weight: null });
  await calendar();
  await click("BIO 101");
  await waitFor(() => expect(screen.queryByRole("button", { name: /Lecture/ })).toBeNull());
  expect(screen.getByRole("button", { name: /HW 3/ })).toBeVisible();
  await click("BIO 101");
  expect(await screen.findAllByRole("button", { name: /Lecture/ })).toHaveLength(6);
});

test("the week shows only the hours in use, with boxes as tall as they are long", async () => {
  await saveEvent(db, { ...lecture, startTime: "10:30", endTime: "11:00" });
  await saveEvent(db, { ...lecture, title: "Lab", startTime: "11:00", endTime: "12:00" });
  await calendar();
  await click("Week");
  expect(await screen.findByRole("heading", { level: 1, name: "January 4 – 10, 2026" })).toBeVisible();
  expect(screen.getByText("10am")).toBeVisible();
  expect(screen.getByText("11am")).toBeVisible();
  expect(screen.queryByText("9am")).toBeNull();
  expect(screen.queryByText("12pm")).toBeNull();
  const height = async (name: RegExp) => Number.parseFloat((await inDay("Monday, January 5", name)).style.height);
  expect(await height(/Lab/)).toBeCloseTo((await height(/Lecture/)) * 2 + 2);
});

test("a day can be opened to see its notes and add some", async () => {
  await saveEvent(db, { ...lecture, notes: "Bring the lab sheet" });
  await saveAssignment(db, { courseId: null, title: "HW 3", description: "Pages 4 to 9", dueAt: "2026-01-07", weight: null });
  await calendar();
  expect(screen.queryByText("Bring the lab sheet")).toBeNull();
  await click("Show Wednesday, January 7");
  expect(await screen.findByRole("heading", { level: 1, name: "Wednesday, January 7" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Day" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Bring the lab sheet")).toBeVisible();
  expect(screen.getByText("Pages 4 to 9")).toBeVisible();

  await openLecture("Wednesday, January 7");
  await user.clear(screen.getByLabelText("Notes"));
  await user.type(screen.getByLabelText("Notes"), "Quiz today");
  await user.click(screen.getByRole("checkbox", { name: "Only this day" }));
  await click("Save this day");
  expect(await screen.findByText("Quiz today")).toBeVisible();
  await click("Next day");
  await click("Next day");
  expect(await screen.findByText("Bring the lab sheet")).toBeVisible();
});

test("an assignment can be ticked off on the calendar", async () => {
  await saveAssignment(db, { courseId: null, title: "HW 3", description: "", dueAt: "2026-01-07", weight: null });
  await calendar();
  await user.click(within(await day("Wednesday, January 7")).getByRole("checkbox", { name: "HW 3" }));
  await waitFor(async () => expect(await listAssignments(db)).toMatchObject([{ status: "done" }]));
});

test("the current time is marked on today only", async () => {
  await saveEvent(db, lecture);
  await calendar();
  expect(within(await day("Monday, January 5")).getByText("9:00am")).toBeVisible();
  expect(screen.getAllByText("9:00am")).toHaveLength(1);
  await click("Week");
  expect(await screen.findByText("9:00am")).toBeVisible();
  await click("Next week");
  await waitFor(() => expect(screen.queryByText("9:00am")).toBeNull());
});

test("outside the hours shown, the current time never stands in for an hour", async () => {
  await saveEvent(db, { ...lecture, startTime: "10:00", endTime: "12:00" });
  await calendar();
  await click("Week");
  expect(await screen.findByText("9:00am")).toBeVisible();
  expect(screen.getByText("10am")).toBeVisible();
});

test("times are typed the short way, and PM is assumed", async () => {
  start();
  await nav("Add");
  await click("Event");
  await user.type(await screen.findByLabelText("Title"), "Office hours");
  await user.click(screen.getByRole("checkbox", { name: "One day only" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-01-08" } });
  await user.type(screen.getByLabelText("Starts at"), "930 am");
  expect(screen.getByLabelText("Starts at")).toHaveValue("930");
  expect(screen.getByLabelText("Starts at: AM or PM")).toHaveValue("AM");
  await user.type(screen.getByLabelText("Ends at"), "11");
  expect(screen.getByLabelText("Ends at: AM or PM")).toHaveValue("AM");
  await user.selectOptions(screen.getByLabelText("Ends at: AM or PM"), "PM");
  await user.tab();
  expect(screen.getByLabelText("Ends at")).toHaveValue("11:00");
  await click("Add event");
  await waitFor(async () => expect(await listEvents(db)).toMatchObject([{ startTime: "09:30", endTime: "23:00", isAllDay: false }]));
  expect(screen.getByLabelText("Starts at")).toHaveValue("");
});

test("an all-day event needs no times and shows above the hours", async () => {
  start();
  await nav("Add");
  await click("Event");
  await user.type(await screen.findByLabelText("Title"), "Field trip");
  await user.click(screen.getByRole("checkbox", { name: "One day only" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-01-06" } });
  await click("Add event");
  expect(await screen.findByRole("alert")).toHaveTextContent("tick All day");
  await user.click(screen.getByRole("checkbox", { name: "All day" }));
  expect(screen.queryByLabelText("Starts at")).toBeNull();
  await click("Add event");
  await waitFor(async () => expect(await listEvents(db)).toMatchObject([{ title: "Field trip", isAllDay: true, startTime: "" }]));
  await nav("Calendar");
  await click("Week");
  await click(/Field trip/);
  expect(screen.getByRole("checkbox", { name: "All day" })).toBeChecked();
});

test("a due time typed wrong is not dropped silently", async () => {
  start();
  await nav("Add");
  await user.type(await screen.findByLabelText("Title"), "Essay");
  await user.type(screen.getByLabelText("Due time (optional)"), "3:75");
  expect(screen.getByLabelText("Due time (optional)")).toBeInvalid();
  await click("Add assignment");
  expect(await listAssignments(db)).toEqual([]);
});

test("a mock test can be typed, checked on the way, and explains every answer", async () => {
  const id = await saveExam(db, { name: "Midterm", courseId: null, examDate: null });
  const { set } = readSet({
    questions: [
      { type: "choice", prompt: "What makes ATP?", choices: ["Nucleus", "Mitochondria"], answers: [1], hints: ["Folds"], explanation: "It runs respiration", solution: ["Look for folds"] },
      { type: "open", prompt: "Why are cells small?", model: "Surface to volume" },
    ],
  });
  await updateStudySet(db, id, () => set);
  start();
  await nav("Study");
  await click(/Midterm/);
  await click("Typed");
  await click("After each question");
  await user.click(screen.getByRole("checkbox", { name: "Allow hints" }));
  await user.click(screen.getByRole("checkbox", { name: "Time limit" }));
  await click("Types, topics and more");
  await click(/^Explain/);
  expect(screen.getByText("1 of 1 that match")).toBeVisible();
  await click(/^Explain/);
  await click("Start test");
  for (let i = 0; i < 2; i++) {
    if (screen.queryByText("What makes ATP?")) {
      expect(screen.queryByRole("button", { name: /Nucleus/ })).toBeNull();
      await click("Hint");
      expect(screen.getByText("Hint: Folds")).toBeVisible();
      await user.type(screen.getByLabelText("Your answer"), "ribosome");
      await click("Check");
      expect(screen.getByText("Look for folds")).toBeVisible();
    } else await user.type(screen.getByLabelText("Your answer"), "Food gets in");
    if (i === 0) await click("Next");
  }
  await click("Hand in");
  expect(await screen.findByText("Mark your written answers")).toBeVisible();
  await click("Got it");
  await click("See results");
  expect(await screen.findByText("1 of 2 right")).toBeVisible();
  expect(screen.getByText("ribosome")).toBeVisible();
  expect(screen.queryByText("Food gets in")).toBeNull();
  await click("All (2)");
  expect(screen.getByText("Food gets in")).toBeVisible();
  await click("Practice the 1 you missed");
  expect(await screen.findByRole("button", { name: /Nucleus/ })).toBeVisible();
  expect(await listReviews(db)).toHaveLength(2);
});

test("handing in with gaps asks first", async () => {
  const id = await saveExam(db, { name: "Midterm", courseId: null, examDate: null });
  await updateStudySet(db, id, () => readWritten("One?\n= 1\n\nTwo?\n= 2").set);
  start();
  await nav("Study");
  await click(/Midterm/);
  await click("Multiple choice");
  await click("Start test");
  await user.click(within(await screen.findByRole("group", { name: "Choices" })).getAllByRole("button")[0]);
  await click("Hand in");
  expect(await screen.findByText("1 without an answer")).toBeVisible();
  await click("Hand in anyway");
  expect(await screen.findByText(/of 2 right/)).toBeVisible();
});

test("a lesson grows with more parts, and opens where it was left", async () => {
  start();
  await newSet("Growth unit");
  const paste = async (value: object) => {
    await user.click(await screen.findByLabelText("The AI's answer"));
    await user.paste(JSON.stringify(value));
    await click("Read answer");
    await click("Add 1 item");
  };
  await paste({ ...LESSON.lessons[0], next: ["Halving"] });
  await click("Open Growth");
  await click("Get these parts");
  await click("Copy lesson prompt");
  await waitFor(() => expect(copyText).toHaveBeenLastCalledWith(expect.stringMatching(/"continues": "Growth"[\s\S]*Write about: Halving/)));
  await paste({
    title: "Growth",
    continues: "Growth",
    variables: [{ id: "h", label: "Halvings", min: 0, max: 5, step: 1, value: 2 }],
    sections: [{ title: "Halving", blocks: [{ type: "example", problem: "Halve 8", steps: [{ text: "8 / 2" }, { text: "Once more: {{8 / 2 ^ h}}" }], answer: "2" }] }],
  });
  expect(await screen.findByRole("heading", { name: "Halving" })).toBeVisible();
  expect(screen.queryByText("8 / 2")).toBeNull();
  await click("Show the first step");
  expect(screen.getByText("8 / 2")).toBeVisible();
  await click("Next step");
  expect(screen.getByText("Once more: 2")).toBeVisible();
  await click("All lessons");
  await click("Open Growth");
  expect(await screen.findByRole("heading", { name: "Halving" })).toBeVisible();
});

test("a map can be made with any AI, clicked through and edited", async () => {
  start();
  await newSet("Cells");
  await click("Copy map prompt");
  await waitFor(() => expect(copyText).toHaveBeenLastCalledWith(expect.stringContaining('"kind": "map"')));
  await user.click(screen.getByLabelText("The AI's answer"));
  await user.paste(MAP_EXAMPLE);
  await click("Read answer");
  await click("Add 1 item");
  expect(await screen.findByRole("heading", { name: "The cell" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Mitochondria", pressed: false }));
  expect(await screen.findByText(/once free bacteria/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Outer membrane" }));
  expect(screen.getByText("Lets small molecules through")).toBeVisible();
  await click("Edit");
  await user.type(await screen.findByLabelText("Notes, one per line"), "{Enter}My own note");
  await click("Save idea");
  await click("Explore");
  expect(await screen.findByText("My own note")).toBeVisible();
});

test("whole kinds can be left out of an answer, and the map can always grow", async () => {
  start();
  await newSet("Cells");
  await user.click(screen.getByLabelText("The AI's answer"));
  await user.paste(JSON.stringify({ ...JSON.parse(MAP_EXAMPLE), questions: [{ type: "text", prompt: "One?", accept: ["a"] }], flashcards: [{ front: "f1", back: "b" }, { front: "f2", back: "b" }], notes: [{ heading: "h", points: ["p"] }] }));
  await click("Read answer");
  await user.click(await screen.findByRole("checkbox", { name: "Add cards" }));
  await user.click(screen.getByRole("checkbox", { name: "Add notes" }));
  await user.click(screen.getByRole("checkbox", { name: "f2: b" }));
  expect(screen.getByText("1 of 2")).toBeVisible();
  await user.click(screen.getByRole("checkbox", { name: "Add cards" }));
  await click("Add 2 items");
  await click("Cards");
  expect(await screen.findByText(/No cards yet/)).toBeVisible();
  await click("Map");
  await click("Copy map prompt");
  await waitFor(() => expect(copyText).toHaveBeenLastCalledWith(expect.stringContaining("already has a map with these ideas")));
});
