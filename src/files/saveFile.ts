import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";

/** Asks where to save, then writes the file. False if the user cancels. */
export async function saveTextFile(name: string, text: string): Promise<boolean> {
  const path = await save({ defaultPath: name, filters: [{ name: "Helpmi", extensions: ["helpmi"] }] });
  if (!path) return false;
  await writeTextFile(path, text);
  return true;
}
