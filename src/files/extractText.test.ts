import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { extractText } from "./extractText";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const office = (name: string, files: Record<string, string>) =>
  new File([zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))) as BlobPart], name);
const slide = (...lines: string[]) => `<p:sld ${A}>${lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("")}</p:sld>`;

function pdf(...pages: string[]) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  pages.forEach((text, i) => {
    const stream = text ? `BT /F1 12 Tf 72 720 Td (${text}) Tj ET` : "";
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return new File([`${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`], "notes.pdf");
}

test("TXT is read as is", async () => {
  expect(await extractText(new File(["héllo\nworld"], "a.TXT"))).toEqual({ text: "héllo\nworld", needsOcr: false });
});
test("DOCX keeps paragraphs, tabs and split runs", async () => {
  const file = office("a.docx", {
    "word/document.xml": `<w:document ${W}><w:body><w:p><w:r><w:t>Cel</w:t></w:r><w:r><w:t>ls &amp; lists</w:t></w:r></w:p><w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t></w:r></w:p></w:body></w:document>`,
  });
  expect(await extractText(file)).toEqual({ text: "Cells & lists\nA\tB", needsOcr: false });
});
test("PPTX reads slides in number order, with notes", async () => {
  const file = office("a.pptx", {
    "ppt/slides/slide10.xml": slide("Ten"),
    "ppt/slides/slide2.xml": slide("Two"),
    "ppt/slides/slide1.xml": slide("One", "more"),
    "ppt/notesSlides/notesSlide1.xml": slide("Say hello"),
  });
  expect((await extractText(file)).text).toBe("Slide 1\nOne\nmore\n\nSlide 2\nTwo\n\nSlide 10\nTen\n\nSpeaker notes\nSay hello");
});
test("PDF text is read page by page", async () => {
  expect(await extractText(pdf("First page about cells", "Second page about lists"))).toEqual({
    text: "First page about cells\n\nSecond page about lists",
    needsOcr: false,
  });
});
test("a PDF with no text needs OCR", async () => expect(await extractText(pdf(""))).toEqual({ text: "", needsOcr: true }));
test("images need OCR", async () => expect(await extractText(new File([], "a.JPG"))).toEqual({ text: "", needsOcr: true }));
test.each(["a.docx", "a.pptx", "a.pdf"])("a damaged %s gives a clear error", async (name) => {
  await expect(extractText(new File(["not really"], name))).rejects.toThrow(`${name} could not be opened`);
});
test("old and unknown formats are refused by name", async () => {
  await expect(extractText(new File(["x"], "old.ppt"))).rejects.toThrow("old.ppt is not a supported file");
});
