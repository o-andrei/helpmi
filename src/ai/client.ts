import type { Db } from "../db/db";
import { getSettings } from "../db/settings";

export type Http = (url: string, init?: RequestInit) => Promise<Response>;

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** Services that accept the common "chat completions" request format. */
export const PROVIDERS = [
  ["https://api.openai.com/v1", "OpenAI"],
  ["https://generativelanguage.googleapis.com/v1beta/openai", "Google Gemini"],
  ["https://openrouter.ai/api/v1", "OpenRouter"],
  ["http://localhost:11434/v1", "Ollama (on this computer)"],
] as const;

export async function loadAiConfig(db: Db): Promise<AiConfig> {
  const settings = await getSettings(db);
  const baseUrl = settings.ai_base_url || PROVIDERS[0][0];
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseUrl);
  if (!settings.ai_model || (!settings.ai_api_key && !isLocal)) {
    throw new Error("Add your AI key and choose a model in Settings first.");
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
  /** A data: URL. */
  image?: string;
}

export async function complete(config: AiConfig, prompt: Prompt, http: Http): Promise<string> {
  const content = prompt.image
    ? [
        { type: "text", text: prompt.text },
        { type: "image_url", image_url: { url: prompt.image } },
      ]
    : prompt.text;
  const answer = (await request(config, "/chat/completions", http, {
    model: config.model,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content },
    ],
  })) as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
  const choice = answer.choices?.[0];
  if (choice?.finish_reason === "length") throw new Error("The AI's answer was cut off. Try again with less material.");
  if (!choice?.message?.content) throw new Error("The AI's answer was empty. Try again.");
  return choice.message.content;
}

export async function listModels(config: Omit<AiConfig, "model">, http: Http): Promise<string[]> {
  const answer = (await request(config, "/models", http)) as { data?: { id: string }[] };
  return (answer.data ?? []).map((model) => model.id).sort();
}
