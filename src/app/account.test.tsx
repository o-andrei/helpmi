import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { type Account, createAccount } from "../account/account";
import { fakeCrypto, fakeServer } from "../account/fakes";
import { copyText } from "../clipboard";
import { listCourses, saveCourse } from "../db/courses";
import type { Db } from "../db/db";
import { getSettings } from "../db/settings";
import { openTestDb } from "../db/testDb";
import { openBrowser } from "../ai/browserSignIn";
import { http } from "../http";
import { App } from "./App";

let online: ReturnType<typeof fakeServer>;
vi.mock("../clipboard", () => ({ copyText: vi.fn(async () => {}) }));
vi.mock("../http", () => ({ http: vi.fn() }));
vi.mock("../ai/browserSignIn", async (original) => ({ ...(await original<object>()), openBrowser: vi.fn(), cancelSignIn: vi.fn() }));
vi.mock("../account/server", async (original) => ({ ...(await original<object>()), createServer: () => online.server }));
vi.mock("../account/crypto", async () => ({ nativeCrypto: (await import("../account/fakes")).fakeCrypto }));

const EMAIL = "sam@example.com";
const PASSWORD = "correct horse battery";
const NEXT = "another long password";
const biology = { name: "Biology", code: "BIO 101", color: "#3b82f6" };
const user = userEvent.setup({ delay: null });
let db: Db;
let otherDb: Db;
let other: Account;

const click = async (name: string | RegExp) => user.click(await screen.findByRole("button", { name }));
const type = async (label: string | RegExp, text: string) => user.type(await screen.findByLabelText(label), text);
const inDialog = async (name: string) => user.click(within(await screen.findByRole("dialog")).getByRole("button", { name }));
const openSettings = async () => {
  render(<App db={db} />);
  await user.click(within(await screen.findByRole("navigation")).getByRole("button", { name: "Settings" }));
};
/** An account made on another computer, with one course in it. */
const signUpElsewhere = async () => {
  await other.signUp(EMAIL, PASSWORD);
  await other.confirmEmail(EMAIL, "123456");
  const { recoveryCode } = await other.signIn(EMAIL, PASSWORD);
  await saveCourse(otherDb, biology);
  await other.sync();
  return recoveryCode ?? "";
};
const signInHere = async () => {
  await openSettings();
  await click("Sign in");
  await type("Email", EMAIL);
  await type("Password", PASSWORD);
  await inDialog("Sign in");
  await screen.findByText(EMAIL);
};

beforeEach(async () => {
  online = fakeServer();
  [db, otherDb] = [await openTestDb(), await openTestDb()];
  other = createAccount(otherDb, online.server, fakeCrypto);
});

test("without an account nothing is sent, and the Sync button leads to Settings", async () => {
  const signIn = vi.spyOn(online.server, "version");
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  render(<App db={db} />);
  await click("Sign in to sync");
  expect(await screen.findByRole("button", { name: "Create account" })).toBeVisible();
  expect(scroll).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "Copy prompt" })).toBeNull();
  expect(signIn).not.toHaveBeenCalled();
  expect(http).not.toHaveBeenCalled();
});

test("signing up asks for the emailed code, then shows the recovery code until it is saved", async () => {
  await saveCourse(db, biology);
  await openSettings();
  await click("Create account");
  await type("Email", EMAIL);
  await type(/^Password \(/, PASSWORD);
  await type("Password again", "something else");
  await inDialog("Create account");
  expect(await screen.findByRole("alert")).toHaveTextContent("not the same");
  await user.clear(screen.getByLabelText("Password again"));
  await type("Password again", PASSWORD);
  await inDialog("Create account");
  await type("Code from the email", "123456");
  await click("Continue");

  const code = (await screen.findByLabelText("Recovery code")).textContent;
  expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
  await click("Copy");
  expect(copyText).toHaveBeenCalledWith(code);
  await user.click(screen.getByRole("checkbox", { name: "I saved this code" }));
  await click("Done");
  expect(await screen.findByText(/Synced just now/)).toBeVisible();
  await other.signIn(EMAIL, PASSWORD);
  await other.sync();
  expect(await listCourses(otherDb)).toMatchObject([biology]);
});

test("signing in brings the data here, and later changes sync by themselves", async () => {
  await signUpElsewhere();
  await signInHere();
  await waitFor(async () => expect(await listCourses(db)).toMatchObject([biology]));
  await saveCourse(otherDb, { ...biology, name: "Chemistry" });
  await other.sync();
  await click(/^Sync ?Synced/);
  await waitFor(async () => expect(await listCourses(db)).toHaveLength(2));
});

test("syncing once does not start the next sync", async () => {
  await signUpElsewhere();
  await signInHere();
  await screen.findByText(/Synced just now/);
  await new Promise((r) => setTimeout(r, 3500));
  const version = vi.spyOn(online.server, "version");
  await new Promise((r) => setTimeout(r, 3500));
  expect(version).not.toHaveBeenCalled();
}, 15000);

test("two-step login is turned on here and asked for at the next sign-in", async () => {
  await signUpElsewhere();
  await signInHere();
  await click("Two-step login");
  await type("Password", PASSWORD);
  await click("Continue");
  expect(await screen.findByAltText("Square code to scan")).toHaveAttribute("src", expect.stringMatching(/^data:image\/svg/));
  await type("Code from your authenticator app", "123456");
  await click("Turn on");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await click("Sign out of Helpmi");
  await click("Keep it and sign out");
  await click("Sign in");
  await type("Email", EMAIL);
  await type("Password", PASSWORD);
  await inDialog("Sign in");
  await type("Code from your authenticator app", "123456");
  await inDialog("Sign in");
  expect(await screen.findByText(EMAIL)).toBeVisible();
});

test("a forgotten password is reset with the emailed code and the recovery code, and a wrong one can be tried again", async () => {
  const recoveryCode = await signUpElsewhere();
  await openSettings();
  await click("Sign in");
  await click("Forgot password");
  await type("Email", EMAIL);
  await click("Send code");
  await type("Code from the email", "123456");
  await type("Recovery code", "WRONG");
  await type("New password", NEXT);
  await type("New password again", NEXT);
  await click("Set password");
  expect(await screen.findByRole("alert")).toHaveTextContent("recovery code");
  await user.clear(screen.getByLabelText("Recovery code"));
  await type("Recovery code", recoveryCode);
  await click("Set password");
  expect(await screen.findByText(EMAIL)).toBeVisible();
  await waitFor(async () => expect(await listCourses(db)).toHaveLength(1));
});

test("someone with neither the password nor the recovery code can erase the online copy", async () => {
  await signUpElsewhere();
  await saveCourse(db, biology);
  await openSettings();
  await click("Sign in");
  await click("Forgot password");
  await type("Email", EMAIL);
  await click("Send code");
  await type("Code from the email", "123456");
  await click("I lost my recovery code");
  await click("Erase the online copy");
  await waitFor(() => expect(online.users.size).toBe(0));
  expect(await listCourses(db)).toHaveLength(1);
});

test("a computer signed out from elsewhere says so and keeps its data", async () => {
  await signUpElsewhere();
  await signInHere();
  await waitFor(async () => expect(await listCourses(db)).toHaveLength(1));
  await other.signOutEverywhere();
  await click(/^Sync ?Synced/);
  expect(await screen.findByRole("button", { name: "Create account" })).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("signed out");
  expect(await listCourses(db)).toHaveLength(1);
});

test("signing out can take the data off this computer, and deleting the account asks for the password", async () => {
  await signUpElsewhere();
  await signInHere();
  await click("Sign out of Helpmi");
  await click("Remove it and sign out");
  await screen.findByRole("button", { name: "Create account" });
  expect(await listCourses(db)).toHaveLength(0);
  await click("Sign in");
  await type("Email", EMAIL);
  await type("Password", PASSWORD);
  await inDialog("Sign in");
  await screen.findByText(EMAIL);
  await click("Delete account");
  await type("Password", PASSWORD);
  await inDialog("Delete account");
  await screen.findByRole("button", { name: "Create account" });
  expect(online.users.size).toBe(0);
  expect((await getSettings(db)).account_key).toBeUndefined();
});

test("continuing with Google asks for a new password first, and on the next computer only for that one", async () => {
  vi.mocked(openBrowser).mockResolvedValue({ port: 5000, query: `code=${EMAIL}` });
  await openSettings();
  await click("Create account");
  await click("Continue with Google");
  expect(screen.queryByRole("button", { name: "Continue with Microsoft" })).toBeNull();
  await type(/^Password \(/, PASSWORD);
  await type("Password again", PASSWORD);
  await inDialog("Create account");
  await user.click(await screen.findByRole("checkbox", { name: "I saved this code" }));
  await click("Done");
  await screen.findByText(EMAIL);
  await click("Sign out of Helpmi");
  await click("Keep it and sign out");
  await click("Sign in");
  await click("Continue with Google");
  await type("Helpmi password", PASSWORD);
  await click("Unlock");
  expect(await screen.findByText(EMAIL)).toBeVisible();
});

test("a Google sign-in that fails returns to the form with the reason", async () => {
  vi.mocked(openBrowser).mockRejectedValue("Sign-in was cancelled.");
  await openSettings();
  await click("Sign in");
  await click("Continue with Google");
  expect(await screen.findByRole("alert")).toHaveTextContent("cancelled");
  expect(screen.getByLabelText("Email")).toBeVisible();
});
