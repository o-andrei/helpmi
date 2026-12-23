import { writeText } from "@tauri-apps/plugin-clipboard-manager";

/** Copies through the operating system, which works the same on Mac and Windows. */
export const copyText = (text: string): Promise<void> => writeText(text);
