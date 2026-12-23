import type { Db } from "../db/db";
import { getSettings } from "../db/settings";
import { CHATGPT, chatGptToken, completeWithPlan, listPlanModels } from "./chatGpt";
import { OPENROUTER } from "./openRouter";

export type Http = (url: string, init?: RequestInit) => Promise<Response>;

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** ChatGPT signs in. The others accept the common "chat completions" request format. */
export const PROVIDERS = [
  [OPENROUTER, "OpenRouter"],
  [CHATGPT, "ChatGPT plan"],
  ["https://generativelanguage.googleapis.com/v1beta/openai", "Google Gemini"],
  ["https://api.openai.com/v1", "OpenAI API"],
  ["https://api.mistral.ai/v1", "Mistral"],
  ["https://api.groq.com/openai/v1", "Groq"],
  ["https://api.deepseek.com/v1", "DeepSeek"],
  ["https://api.x.ai/v1", "xAI Grok"],
  ["http://localhost:11434/v1", "Ollama (on this computer)"],
  ["http://localhost:1234/v1", "LM Studio (on this computer)"],
] as const;

export async function loadAiConfig(db: Db, http: Http): Promise<AiConfig> {
  const settings = await getSettings(db);
  const baseUrl = settings.ai_base_url || PROVIDERS[0][0];
  if (baseUrl === CHATGPT && settings.ai_model) return { baseUrl, apiKey: await chatGptToken(db, http), model: settings.ai_model };
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseUrl);
  if (!settings.ai_model || (!settings.ai_api_key && !isLocal)) {
    throw new Error("Connect an AI in Settings first, or use the “Any AI app” tab in Add.");
  }
  return { baseUrl, apiKey: settings.ai_api_key ?? "", model: settings.ai_model };
}

function explain(status: number): string {
  if (status === 401 || status === 403) return "The AI provider refused your key. Check it in Settings.";
  if (status === 404) return "The AI provider does not know that model or address. Check them in Settings.";
  if (status === 413) return "That is too much material for one request. Remove some and try again.";
  if (status === 429) return "You have reached your AI provider's rate limit or run out of credit. Try again later.";
  return `The AI provider returned an error (${status}). Try again.`;
}

async function request(config: Omit<AiConfig, "model">, path: string, http: Http, body?: unknown): Promise<unknown> {
  const response = await http(`${config.baseUrl.replace(/\/+$/, "")}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(config.apiKey && { Authorization: `Bearer ${config.apiKey}` }),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw new Error("Could not reach the AI provider. Check your connection.");
  });
  if (!response.ok) throw new Error(explain(response.status));
  return response.json();
}

export interface Prompt {
  system: string;
  text: string;
}

/** With `mayBeCut`, an answer that ran out of room is returned as far as it got. */
export async function complete(config: AiConfig, prompt: Prompt, http: Http, { mayBeCut = false } = {}): Promise<string> {
  if (config.baseUrl === CHATGPT) return completeWithPlan(config.apiKey, config.model, prompt, http);
  const answer = (await request(config, "/chat/completions", http, {
    model: config.model,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.text },
    ],
  })) as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
  const choice = answer.choices?.[0];
  if (choice?.finish_reason === "length" && !(mayBeCut && choice.message?.content)) throw new Error("The AI's answer was cut off. Try again with less material.");
  if (!choice?.message?.content) throw new Error("The AI's answer was empty. Try again.");
  return choice.message.content;
}

export async function listModels(config: Omit<AiConfig, "model">, http: Http): Promise<string[]> {
  if (config.baseUrl === CHATGPT) return listPlanModels(config.apiKey, http);
  const answer = (await request(config, "/models", http)) as { data?: { id: string }[] };
  return (answer.data ?? []).map((model) => model.id).sort();
}
