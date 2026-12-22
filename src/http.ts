import { fetch } from "@tauri-apps/plugin-http";

/** Requests go through the native side, because Canvas and AI providers do not allow them from a web page. */
export const http = (url: string, init?: RequestInit): Promise<Response> => fetch(url, init);
