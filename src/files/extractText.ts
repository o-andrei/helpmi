import { strFromU8, unzipSync } from "fflate";
import { pdfPages } from "./pdf";

export interface Extracted {
  text: string;
  /** True for images and scans, whose text has to be recognized from pixels. */
  needsOcr: boolean;
}

export const IMAGE_TYPES = [".png", ".jpg", ".jpeg", ".webp"];
export const MATERIAL_TYPES = [".pdf", ".pptx", ".docx", ".txt", ".md", ...IMAGE_TYPES];

const extensionOf = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();
export const isImage = (file: File) => IMAGE_TYPES.includes(extensionOf(file.name));

/** Text of every <prefix:p> paragraph in an Office XML part. */
function paragraphs(xml: Uint8Array, prefix: "w" | "a"): string {
  const document = new DOMParser().parseFromString(strFromU8(xml), "application/xml");
  return [...document.getElementsByTagName(`${prefix}:p`)]
    .map((paragraph) =>
      [...paragraph.getElementsByTagName("*")]
        .map((node) => {
          if (node.tagName === `${prefix}:t`) return node.textContent;
          if (node.tagName === `${prefix}:tab`) return "\t";
          return node.tagName === `${prefix}:br` ? "\n" : "";
        })
        .join(""),
    )
    .filter((line) => line.trim())
    .join("\n");
}

async function unzip(file: File) {
  return unzipSync(new Uint8Array(await file.arrayBuffer()));
}

async function readDocx(file: File): Promise<string> {
  const body = (await unzip(file))["word/document.xml"];
  if (!body) throw new Error("No document");
  return paragraphs(body, "w");
}

async function readPptx(file: File): Promise<string> {
  const parts = await unzip(file);
  const numbered = (pattern: RegExp) =>
    Object.keys(parts)
      .flatMap((path) => {
        const number = pattern.exec(path)?.[1];
        return number ? [{ number: Number(number), text: paragraphs(parts[path], "a") }] : [];
      })
      .sort((a, b) => a.number - b.number);
  const slides = numbered(/^ppt\/slides\/slide(\d+)\.xml$/);
  if (!slides.length) throw new Error("No slides");
  const notes = numbered(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/).filter((note) => note.text);
  return [
    ...slides.map((slide) => `Slide ${slide.number}\n${slide.text}`),
    ...(notes.length ? [`Speaker notes\n${notes.map((note) => note.text).join("\n")}`] : []),
  ].join("\n\n");
}

async function read(file: File, extension: string): Promise<Extracted> {
  if (extension === ".docx") return { text: await readDocx(file), needsOcr: false };
  if (extension === ".pptx") return { text: await readPptx(file), needsOcr: false };
  if (extension === ".pdf") {
    const pages = await pdfPages(file);
    const text = pages.filter(Boolean).join("\n\n");
    // Scans often carry a stray character or two, so ask for a little text per page.
    return { text, needsOcr: text.length < pages.length * 10 };
  }
  return { text: await file.text(), needsOcr: false };
}

export async function extractText(file: File): Promise<Extracted> {
  const extension = extensionOf(file.name);
  if (!MATERIAL_TYPES.includes(extension)) {
    throw new Error(`${file.name} is not a supported file. Use PDF, PPTX, DOCX, TXT or an image.`);
  }
  if (IMAGE_TYPES.includes(extension)) return { text: "", needsOcr: true };
  try {
    return await read(file, extension);
  } catch (error) {
    const locked = error instanceof Error && error.name === "PasswordException";
    throw new Error(`${file.name} could not be opened. ${locked ? "It is protected by a password." : "It may be damaged."}`);
  }
}
