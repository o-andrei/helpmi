import { expect, test, vi } from "vitest";
import { complete, listModels } from "./client";

const config = { baseUrl: "https://ai.example.com/v1/", apiKey: "sk-secret", model: "some-model" };
const reply = (content: string, finish_reason = "stop") => Response.json({ choices: [{ message: { content }, finish_reason }] });

test("sends the prompt and returns the answer", async () => {
  const http = vi.fn(async (_url: string, _init?: RequestInit) => reply("hello"));
  expect(await complete(config, { system: "Be brief.", text: "Hi" }, http)).toBe("hello");
  const [url, init] = http.mock.calls[0];
  expect(url).toBe("https://ai.example.com/v1/chat/completions");
  expect(init?.headers).toMatchObject({ Authorization: "Bearer sk-secret" });
  expect(JSON.parse(init?.body as string)).toEqual({
    model: "some-model",
    messages: [
      { role: "system", content: "Be brief." },
      { role: "user", content: "Hi" },
    ],
  });
});
test("attaches an image", async () => {
  const http = vi.fn(async (_url: string, _init?: RequestInit) => reply("ok"));
  await complete(config, { system: "s", text: "Read this", image: "data:image/png;base64,AA" }, http);
  expect(JSON.parse(http.mock.calls[0][1]?.body as string).messages[1].content).toEqual([
    { type: "text", text: "Read this" },
    { type: "image_url", image_url: { url: "data:image/png;base64,AA" } },
  ]);
});
test("local servers need no key", async () => {
  const http = vi.fn(async (_url: string, _init?: RequestInit) => reply("ok"));
  await complete({ ...config, apiKey: "" }, { system: "s", text: "t" }, http);
  expect(http.mock.calls[0][1]?.headers).not.toHaveProperty("Authorization");
});
test.each([
  [401, /key/],
  [404, /model/],
  [429, /limit|credit/],
  [500, /500/],
])("a %i explains itself without leaking the key", async (status, message) => {
  const error = await complete(config, { system: "s", text: "t" }, async () => new Response("bad sk-secret", { status })).catch((e: Error) => e);
  expect((error as Error).message).toMatch(message);
  expect((error as Error).message).not.toContain("sk-secret");
});
test("a cut-off or empty answer is an error", async () => {
  await expect(complete(config, { system: "s", text: "t" }, async () => reply("[{", "length"))).rejects.toThrow("cut off");
  await expect(complete(config, { system: "s", text: "t" }, async () => reply(""))).rejects.toThrow("empty");
});
test("being offline is explained", async () => {
  await expect(complete(config, { system: "s", text: "t" }, async () => Promise.reject(new Error("dns")))).rejects.toThrow("Could not reach");
});
test("lists models by name", async () => {
  expect(await listModels(config, async () => Response.json({ data: [{ id: "b" }, { id: "a" }] }))).toEqual(["a", "b"]);
});
