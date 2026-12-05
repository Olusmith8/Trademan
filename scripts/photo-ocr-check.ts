/** Manual check: builds a test "photo" with contact details on it, runs the redaction pipeline and saves both versions. */
import fs from "node:fs";
import sharp from "sharp";
import { processPhoto } from "../lib/job-photos";

async function main() {
  const out = process.argv[2] ?? ".";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="900">
    <rect width="100%" height="100%" fill="#d8dde3"/>
    <rect x="60" y="60" width="900" height="380" rx="20" fill="#ffffff"/>
    <text x="100" y="150" font-family="Arial" font-size="56" font-weight="bold" fill="#123">SMITH PLUMBING LTD</text>
    <text x="100" y="230" font-family="Arial" font-size="44" fill="#123">Call 07700 900123</text>
    <text x="100" y="300" font-family="Arial" font-size="40" fill="#123">info@smithplumbing.co.uk</text>
    <text x="100" y="370" font-family="Arial" font-size="40" fill="#123">www.smithplumbing.co.uk</text>
    <rect x="300" y="560" width="520" height="130" fill="#f5d000" stroke="#000" stroke-width="4"/>
    <text x="330" y="660" font-family="Arial" font-size="100" font-weight="bold" fill="#000">AB12 CDE</text>
    <text x="1000" y="800" font-family="Arial" font-size="40" fill="#123">Leeds LS6 1AB</text>
    <text x="1000" y="150" font-family="Arial" font-size="40" fill="#123">Boiler pressure low</text>
  </svg>`;
  const jpg = await sharp(Buffer.from(svg)).jpeg().withMetadata({ exif: { IFD0: { Make: "TestCam" } } }).toBuffer();
  const t = Date.now();
  const p = await processPhoto(jpg, "test.jpg");
  console.log(`${Date.now() - t} ms`, p.width, p.height, p.redactions, "exif kept:", !!(await sharp(p.original).metadata()).exif);
  fs.writeFileSync(`${out}/original.jpg`, p.original);
  fs.writeFileSync(`${out}/blurred.jpg`, p.blurred);
  process.exit(0);
}
main();
