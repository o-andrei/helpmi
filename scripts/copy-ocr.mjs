// Puts the OCR engine and its English data in public/, so the app can read images offline.
import { cpSync, mkdirSync } from "node:fs";

mkdirSync("public/ocr", { recursive: true });
for (const file of [
  "tesseract.js/dist/worker.min.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
]) {
  cpSync(`node_modules/${file}`, `public/ocr/${file.split("/").pop()}`);
}
