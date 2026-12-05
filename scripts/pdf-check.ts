/** Manual check: renders a sample insurance PDF to page images and saves them, to eyeball PDF rendering. */
import fs from "node:fs";
import { renderPdfPages } from "../lib/pdf-pages";
import { makePdf } from "./fixtures/make-pdf";

async function main() {
  const out = process.argv[2] ?? ".";
  const pdf = makePdf([["CERTIFICATE OF INSURANCE", "Public Liability: 2,000,000 GBP", "Insured: Flow Plumbing Ltd", "Valid to 03/04/2027"], ["Policy schedule page 2"]], { javascript: true });
  const t = Date.now();
  const r = await renderPdfPages(pdf, "test.pdf", 4, 2400);
  console.log(`${Date.now() - t} ms, ${r.total} pages, sizes`, r.pages.map((p) => p.length));
  r.pages.forEach((p, i) => fs.writeFileSync(`${out}/page${i + 1}.png`, p));
  process.exit(0);
}
main();
