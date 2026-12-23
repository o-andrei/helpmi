// @vitest-environment node
import { beforeEach, expect, test, vi } from "vitest";
import { listCourses, saveCourse } from "../db/courses";
import type { Db } from "../db/db";
import { exportData } from "../db/transfer";
import { getSettings, saveSettings } from "../db/settings";
import { openTestDb } from "../db/testDb";
import { type Account, createAccount, NeedsCodeError, passwordProblem } from "./account";
import { fakeCrypto, fakeServer } from "./fakes";
import { createServer, SignedOutError } from "./server";

const EMAIL = "sam@example.com";
const PASSWORD = "correct horse battery";
const NEXT = "another long password";

let online: ReturnType<typeof fakeServer>;
let macDb: Db;
let pcDb: Db;
let mac: Account;
let pc: Account;
let recoveryCode: string;
const names = async (db: Db) => (await listCourses(db)).map((c) => c.name);

beforeEach(async () => {
  online = fakeServer();
  [macDb, pcDb] = [await openTestDb(), await openTestDb()];
  [mac, pc] = [macDb, pcDb].map((db) => createAccount(db, online.server, fakeCrypto));
  await mac.signUp(` ${EMAIL.toUpperCase()} `, PASSWORD);
  await expect(mac.signIn(EMAIL, PASSWORD)).rejects.toThrow("Confirm your email");
  await mac.confirmEmail(EMAIL, "123456");
  recoveryCode = (await mac.signIn(EMAIL, PASSWORD)).recoveryCode ?? "";
  await saveCourse(macDb, { name: "Biology", code: "BIO 101", color: "#000" });
  await mac.sync();
});

test("a second computer gets the data with the same password, and no new recovery code", async () => {
  expect(recoveryCode).toBeTruthy();
  await expect(pc.signIn(EMAIL, "wrong password here")).rejects.toThrow("email or password");
  expect(await pc.signIn(EMAIL, PASSWORD)).toEqual({ recoveryCode: null });
  expect(await pc.sync()).toEqual({ isChanged: true, tooLarge: 0 });
  expect(await names(pcDb)).toEqual(["Biology"]);
  expect((await getSettings(pcDb)).account_synced_at).toBeTruthy();
});

test("the server never gets the password, and the sign-in is stored locked and never exported", async () => {
  const [user] = online.users.values();
  expect(user.password).toBe(await fakeCrypto.login(EMAIL, PASSWORD));
  const rows = await macDb.select<{ value: string }>("SELECT value FROM settings WHERE key = 'account_session'");
  expect(rows[0].value).toMatch(/^sealed:/);
  expect(await exportData(macDb)).not.toMatch(/account_|sam@/);
});

test("nothing happens online without an account", async () => {
  expect(await pc.sync()).toBeNull();
});

test("weak passwords are refused before anything is sent", async () => {
  expect(passwordProblem("short", EMAIL)).toContain("12 characters");
  expect(passwordProblem("aaaaaaaaaaaaaaaa", EMAIL)).toContain("repeats");
  expect(passwordProblem("jordan2026spring", "jordan@example.com")).toContain("email");
  expect(passwordProblem(PASSWORD, EMAIL)).toBe("");
  await expect(pc.signUp("pat@example.com", "short")).rejects.toThrow("12 characters");
  expect(online.users.size).toBe(1);
});

test("changing the password keeps the data and signs other computers out", async () => {
  await pc.signIn(EMAIL, PASSWORD);
  await expect(mac.changePassword("not the password", NEXT)).rejects.toThrow("email or password");
  await mac.changePassword(PASSWORD, NEXT);
  await expect(mac.sync()).resolves.toBeTruthy();
  await expect(pc.sync()).rejects.toThrow(SignedOutError);
  await expect(pc.signIn(EMAIL, PASSWORD)).rejects.toThrow();
  await pc.signIn(EMAIL, NEXT);
  await pc.sync();
  expect(await names(pcDb)).toEqual(["Biology"]);
});

test("a password change that stops halfway locks nobody out, even when tried again", async () => {
  const update = vi.spyOn(online.server, "updateUser").mockRejectedValue(new Error("offline"));
  await expect(mac.changePassword(PASSWORD, NEXT)).rejects.toThrow("offline");
  await expect(mac.changePassword(PASSWORD, "yet another password")).rejects.toThrow("offline");
  update.mockRestore();
  await pc.signIn(EMAIL, PASSWORD);
  await pc.sync();
  expect(await names(pcDb)).toEqual(["Biology"]);
  expect([...online.users.values()][0].keys?.old_password_key).toBeNull();
});

test("a forgotten password needs the emailed code and the recovery code", async () => {
  await expect(pc.checkReset(EMAIL, "000000")).rejects.toThrow("wrong or too old");
  const session = await pc.checkReset(EMAIL, "123456");
  await expect(pc.finishReset(EMAIL, session, NEXT, "WRONG")).rejects.toThrow("recovery code");
  await pc.finishReset(EMAIL, session, NEXT, recoveryCode);
  await pc.sync();
  expect(await names(pcDb)).toEqual(["Biology"]);
  await mac.signIn(EMAIL, NEXT);
});

test("a signed-in computer can reset the password without the recovery code", async () => {
  await mac.finishReset(EMAIL, await mac.checkReset(EMAIL, "123456"), NEXT, "");
  await mac.sync();
  await pc.signIn(EMAIL, NEXT);
});

test("with neither, the online copy can be erased to start again, and local data stays", async () => {
  await mac.eraseOnline(await mac.checkReset(EMAIL, "123456"));
  expect(online.users.size).toBe(0);
  expect(await names(macDb)).toEqual(["Biology"]);
});

test("a new recovery code replaces the old one", async () => {
  const next = await mac.newRecoveryCode(PASSWORD);
  const session = await pc.checkReset(EMAIL, "123456");
  await expect(pc.finishReset(EMAIL, session, NEXT, recoveryCode)).rejects.toThrow("recovery code");
  await pc.finishReset(EMAIL, session, NEXT, next);
});

test("the email can be changed, and a try that stops halfway can be finished", async () => {
  await mac.sendEmailChange(PASSWORD, "New@example.com");
  await expect(mac.finishEmailChange(PASSWORD, "new@example.com", "", "")).rejects.toThrow("both emails");
  const update = vi.spyOn(online.server, "updateUser").mockRejectedValueOnce(new Error("offline"));
  await expect(mac.finishEmailChange(PASSWORD, "new@example.com", "123456", "123456")).rejects.toThrow("offline");
  update.mockRestore();
  await mac.finishEmailChange(PASSWORD, "new@example.com", "", "");
  await mac.sync();
  expect((await getSettings(macDb)).account_email).toBe("new@example.com");
  await pc.signIn("new@example.com", PASSWORD);
  await pc.sync();
  expect(await names(pcDb)).toEqual(["Biology"]);
});

test("two-step login asks for a code, and leaves no half sign-in behind", async () => {
  const { factorId } = await mac.startTwoStep(PASSWORD);
  expect(await mac.twoStep()).toBe(false);
  await expect(mac.finishTwoStep(factorId, "000000")).rejects.toThrow("not right");
  await mac.finishTwoStep(factorId, "123456");
  expect(await mac.twoStep()).toBe(true);
  await mac.sync();
  await expect(pc.signIn(EMAIL, PASSWORD)).rejects.toThrow(NeedsCodeError);
  await expect(pc.signIn(EMAIL, PASSWORD, "000000")).rejects.toThrow("not right");
  expect(await mac.devices()).toHaveLength(1);
  await pc.signIn(EMAIL, PASSWORD, "123456");
  await mac.stopTwoStep(PASSWORD, "123456");
  expect(await mac.twoStep()).toBe(false);
});

test("a device can be signed out from another, and keeps its data", async () => {
  await pc.signIn(EMAIL, PASSWORD);
  await pc.sync();
  const other = (await mac.devices()).find((d) => !d.is_this);
  await mac.signOutDevice(other?.id ?? "");
  await expect(pc.sync()).rejects.toThrow("signed out");
  expect((await getSettings(pcDb)).account_key).toBeUndefined();
  expect(await names(pcDb)).toEqual(["Biology"]);
  expect(await pc.sync()).toBeNull();
});

test("signing out can leave the data or take it away", async () => {
  await pc.signIn(EMAIL, PASSWORD);
  await pc.sync();
  await pc.signOut(true);
  await mac.signOut(false);
  expect(await names(pcDb)).toEqual([]);
  expect(await names(macDb)).toEqual(["Biology"]);
  expect(online.sessions.size).toBe(0);
  await pc.signIn(EMAIL, PASSWORD);
  await pc.sync();
  expect(await names(pcDb)).toEqual(["Biology"]);
});

test("signing out ends a session that has run out, and says so when the server cannot be told", async () => {
  await pc.signIn(EMAIL, PASSWORD);
  for (const db of [macDb, pcDb]) {
    const session = JSON.parse((await getSettings(db)).account_session ?? "{}");
    await saveSettings(db, { account_session: JSON.stringify({ ...session, expiresAt: 0 }) });
  }
  expect(await pc.signOut(false)).toBe(true);
  expect(online.sessions.size).toBe(1);
  vi.spyOn(online.server, "refresh").mockRejectedValue(new Error("offline"));
  expect(await mac.signOut(false)).toBe(false);
  expect((await getSettings(macDb)).account_session).toBeUndefined();
});

test("a change that fails online leaves this computer signed in", async () => {
  vi.spyOn(online.server, "updateUser").mockRejectedValue(new Error("offline"));
  await expect(mac.sendEmailChange(PASSWORD, "new@example.com")).rejects.toThrow("offline");
  await expect(mac.sync()).resolves.toBeTruthy();
});

test("signing out waits for a sync that is still running", async () => {
  await pc.signIn(EMAIL, PASSWORD);
  const running = pc.sync();
  await pc.signOut(true);
  await running;
  expect(await names(pcDb)).toEqual([]);
  expect(await pcDb.select("SELECT * FROM sync_items")).toEqual([]);
  expect((await getSettings(pcDb)).account_synced_at).toBeUndefined();
});

test("signing out everywhere and deleting the account both keep local data", async () => {
  await pc.signIn(EMAIL, PASSWORD);
  await pc.signOutEverywhere();
  expect(online.sessions.size).toBe(0);
  await mac.signIn(EMAIL, PASSWORD);
  await expect(mac.deleteAccount("wrong password")).rejects.toThrow();
  await mac.deleteAccount(PASSWORD);
  expect(online.users.size).toBe(0);
  expect(await names(macDb)).toEqual(["Biology"]);
});

test("server errors are put in plain words and never repeat what was sent", async () => {
  const answer = (status: number, body: unknown) => createServer(async () => Response.json(body, { status }));
  await expect(answer(400, { error_code: "invalid_credentials" }).signIn(EMAIL, "secret")).rejects.toThrow("The email or password is not right.");
  await expect(answer(400, { error_code: "refresh_token_not_found" }).sendReset(EMAIL)).rejects.toThrow(SignedOutError);
  await expect(answer(500, { message: "secret detail" }).sendReset(EMAIL)).rejects.toThrow("The sync server could not do this (500). Try again later.");
  await expect(createServer(() => Promise.reject(new Error("dns secret"))).sendReset(EMAIL)).rejects.toThrow("Check your internet connection.");
});

const throughBrowser = async (url: string) => {
  expect(url).toMatch(/authorize\?provider=google&redirect_to=http%3A%2F%2Flocalhost%3A__PORT__%2Fauth%2Fcallback&code_challenge=.{43}&/);
  return { port: 5000, query: `code=${encodeURIComponent("kim@example.com")}` };
};

test("a Google sign-in makes an account whose data only the chosen password opens", async () => {
  const { session, email } = await mac.signInWith("google", throughBrowser);
  expect(await mac.hasKeys(session)).toBe(false);
  await expect(mac.choosePassword(session, email, "short")).rejects.toThrow("12 characters");
  expect(await mac.choosePassword(session, email, PASSWORD)).toBeTruthy();
  await saveCourse(macDb, { name: "Pottery", code: "ART 150", color: "#000" });
  await mac.sync();

  const again = await pc.signInWith("google", throughBrowser);
  expect(await pc.hasKeys(again.session)).toBe(true);
  await expect(pc.unlock(again.session, again.email, "wrong password here")).rejects.toThrow();
  expect(await pc.sync()).toBeNull();
  await pc.unlock(again.session, again.email, PASSWORD);
  await pc.sync();
  expect(await names(pcDb)).toContain("Pottery");
  // The same password also works with the email, so every setting that asks for it works too.
  await mac.changePassword(PASSWORD, NEXT);
  await pc.signIn("kim@example.com", NEXT);
});

test("a Google sign-in to an existing email account asks for its password, or for the recovery code", async () => {
  const throughGoogle = async () => ({ port: 5000, query: `code=${EMAIL}` });
  const { session, email } = await pc.signInWith("google", throughGoogle);
  await pc.finishReset(email, session, NEXT, recoveryCode);
  await pc.sync();
  expect(await names(pcDb)).toEqual(["Biology"]);
  await expect(mac.sync()).rejects.toThrow(SignedOutError);
});

test("a halfway password change is finished by unlocking with either password", async () => {
  for (const password of [PASSWORD, NEXT]) {
    const update = vi.spyOn(online.server, "updateUser").mockRejectedValueOnce(new Error("offline"));
    await expect(mac.changePassword(PASSWORD, NEXT)).rejects.toThrow("offline");
    update.mockRestore();
    const { session, email } = await pc.signInWith("google", async () => ({ port: 5000, query: `code=${EMAIL}` }));
    await pc.unlock(session, email, password);
    expect([...online.users.values()][0].keys?.old_password_key).toBeNull();
    await mac.signIn(EMAIL, password);
  }
});

test("a sign-in that is refused in the browser says so, and an unfinished one is ended", async () => {
  await expect(pc.signInWith("google", async () => ({ port: 5000, query: "error=access_denied" }))).rejects.toThrow("not completed");
  const { session } = await pc.signInWith("google", throughBrowser);
  await pc.abandon(session);
  expect(online.sessions.size).toBe(1);
});

test("cancelling a reset that stopped halfway leaves this computer signed in", async () => {
  const session = await mac.checkReset(EMAIL, "123456");
  vi.spyOn(online.server, "updateUser").mockRejectedValueOnce(new Error("offline"));
  await expect(mac.finishReset(EMAIL, session, NEXT, "")).rejects.toThrow("offline");
  await mac.abandon(session);
  await expect(mac.sync()).resolves.toBeTruthy();
});
