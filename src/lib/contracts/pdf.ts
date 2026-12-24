import type { ContractBlock } from "./text";

/** The box at the end: the signature, or that this copy is not signed. */
export type ContractPdfBox = { heading: string; lines: string[] };

/** A contract as a PDF (built-in Helvetica covers Danish; other characters become "?"). */
export async function contractPdf(blocks: ContractBlock[], box: ContractPdfBox, footer: string): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const known = new Set(font.getCharacterSet());
  const safe = (s: string) => Array.from(s).map((c) => (known.has(c.codePointAt(0) as number) ? c : "?")).join("");
  const ink = rgb(0.18, 0.16, 0.16);
  const W = 595.28;
  const H = 841.89;
  const M = 56;
  let page = doc.addPage([W, H]);
  let y = H - M;

  const wrap = (s: string, size: number, f: typeof font, width: number) => {
    const lines: string[] = [];
    let line = "";
    for (let word of safe(s).split(/\s+/)) {
      if (line && f.widthOfTextAtSize(`${line} ${word}`, size) <= width) {
        line = `${line} ${word}`;
        continue;
      }
      if (line) lines.push(line);
      // A word longer than the line (a checksum) is cut.
      while (f.widthOfTextAtSize(word, size) > width) {
        let n = word.length - 1;
        while (n > 1 && f.widthOfTextAtSize(word.slice(0, n), size) > width) n -= 1;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    return line ? [...lines, line] : lines;
  };
  const put = (s: string, o: { size?: number; f?: typeof font; x?: number; keep?: number; bullet?: boolean } = {}) => {
    const { size = 10.5, f = font, x = M, keep = 0, bullet = false } = o;
    wrap(s, size, f, W - M - x).forEach((l, i) => {
      if (y - size * 1.4 - (i === 0 ? keep : 0) < M + 16) {
        page = doc.addPage([W, H]);
        y = H - M;
      }
      y -= size * 1.4;
      if (bullet && i === 0) page.drawText("•", { x: x - 12, y, size, font, color: ink });
      page.drawText(l, { x, y, size, font: f, color: ink });
    });
  };

  for (const b of blocks) {
    if (b.type === "title") {
      put(b.text, { size: 18, f: bold });
      y -= 8;
      doc.setTitle(safe(b.text));
    } else if (b.type === "heading") {
      y -= 8;
      put(b.text, { size: 12, f: bold, keep: 30 });
      y -= 2;
    } else if (b.type === "text") {
      put(b.text);
      y -= 4;
    } else {
      for (const i of b.items) {
        put(i, { x: M + 14, bullet: true });
        y -= 2;
      }
    }
  }
  // The box starts on a new page when it does not fit whole.
  const height = 45 + box.lines.reduce((n, l) => n + wrap(l, 10.5, font, W - 2 * M).length * 14.7, 0);
  if (y - height < M + 16) {
    page = doc.addPage([W, H]);
    y = H - M;
  } else y -= 16;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: ink });
  y -= 4;
  put(box.heading, { size: 13, f: bold });
  y -= 2;
  for (const l of box.lines) put(l);

  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(safe(`${footer} · ${i + 1}/${pages.length}`), { x: M, y: M - 24, size: 8, font, color: rgb(0.42, 0.45, 0.5) }));
  return doc.save();
}
