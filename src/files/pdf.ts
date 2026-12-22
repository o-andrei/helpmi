import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

// Without web workers (in tests), pdf.js loads its worker code itself.
if (typeof Worker !== "undefined") pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function openPdf(file: File) {
  const data = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({ data, verbosity: pdfjs.VerbosityLevel.ERRORS }).promise;
}

export async function pdfPages(file: File): Promise<string[]> {
  const pdf = await openPdf(file);
  const pages: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    pages.push(
      content.items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
        .join("")
        .trim(),
    );
  }
  await pdf.loadingTask.destroy();
  return pages;
}
