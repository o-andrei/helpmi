import { extractText, isImage } from "./extractText";
import { openPdf } from "./pdf";

/** Pictures of the file's pages: the image itself, or each PDF page drawn at double size. */
async function* pageImages(file: File): AsyncGenerator<{ image: File | HTMLCanvasElement; of: number }> {
  if (isImage(file)) {
    yield { image: file, of: 1 };
    return;
  }
  const pdf = await openPdf(file);
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    yield { image: canvas, of: pdf.numPages };
  }
  await pdf.loadingTask.destroy();
}

/** Reads text off images, on this computer, with files bundled in the app. */
async function ocr(file: File, onProgress: (message: string) => void): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const base = new URL("/ocr", location.href).href;
  const worker = await createWorker("eng", 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: `${base}/tesseract-core-simd-lstm.wasm.js`,
    langPath: base,
    workerBlobURL: false,
  });
  try {
    const pages: string[] = [];
    for await (const { image, of } of pageImages(file)) {
      onProgress(`Reading ${file.name}, page ${pages.length + 1} of ${of}`);
      pages.push((await worker.recognize(image)).data.text.trim());
    }
    return pages.join("\n\n").trim();
  } finally {
    await worker.terminate();
  }
}

/** Text of any supported file, using OCR for images and scans. */
export async function readFile(file: File, onProgress: (message: string) => void = () => {}): Promise<string> {
  onProgress(`Reading ${file.name}`);
  const { text, needsOcr } = await extractText(file);
  const result = needsOcr ? await ocr(file, onProgress) : text;
  if (!result.trim()) throw new Error(`No text was found in ${file.name}.`);
  return result;
}
