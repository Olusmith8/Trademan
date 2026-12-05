/** Builds small, valid PDFs for tests: one page per entry, each with a few lines of Helvetica text. Optional extras. */
export function makePdf(pages: string[][], opts: { javascript?: boolean } = {}) {
  const objs: string[] = [];
  const add = (s: string) => { objs.push(s); return objs.length; };
  const catalogId = add(""); // filled below
  const pagesId = add("");
  const fontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids: number[] = [];
  for (const lines of pages) {
    const text = lines.map((l, i) => `BT /F1 28 Tf 60 ${740 - i * 48} Td (${l.replace(/[()\\]/g, "")}) Tj ET`).join("\n");
    const contentId = add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`));
  }
  const js = opts.javascript ? add("<< /S /JavaScript /JS (app.alert('pwned');) >>") : 0;
  objs[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R${js ? ` /OpenAction ${js} 0 R` : ""} >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
