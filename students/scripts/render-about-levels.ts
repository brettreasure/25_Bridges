// Writes the CEFR ↔ Engoo table into the main site's about.html from
// convex/lib/engooLevels.ts (BUILD_SPEC_LESSONS.md §7). The main site is
// static HTML with no build step, so the table is generated here and
// committed. Rerun after changing the mapping data:
//
//   npx tsx scripts/render-about-levels.ts

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cefrEngooRows } from "../convex/lib/engooLevels";
import { CEFR_DISPLAY } from "../convex/lib/cambridgeResults";
import { CEFR_COLOURS } from "../src/lib/levels";

const aboutPath = resolve(import.meta.dirname, "../../about.html");
const START = /<!-- engoo-levels:start[^>]*-->/;
const END = "<!-- engoo-levels:end -->";

const indent = "        ";
const rows = cefrEngooRows()
  .map(
    (r) =>
      `${indent}    <tr><td><span class="cefr-badge" style="background:${CEFR_COLOURS[r.cefr]}">${CEFR_DISPLAY[r.cefr]}</span></td><td>${r.engooLevels}</td><td>${r.engooLabel}</td></tr>`
  )
  .join("\n");

const table = [
  `${indent}<table class="levels-table">`,
  `${indent}  <thead><tr><th>CEFR level</th><th>Engoo levels</th><th>Engoo's label</th></tr></thead>`,
  `${indent}  <tbody>`,
  rows,
  `${indent}  </tbody>`,
  `${indent}</table>`,
].join("\n");

const html = readFileSync(aboutPath, "utf8");
const start = html.match(START);
const endIdx = html.indexOf(END);
if (!start || start.index === undefined || endIdx < start.index) {
  throw new Error("engoo-levels markers not found in about.html");
}
const before = html.slice(0, start.index + start[0].length);
const after = html.slice(endIdx);
writeFileSync(aboutPath, `${before}\n${table}\n${indent}${after}`);
console.log(`Wrote ${cefrEngooRows().length} rows to ${aboutPath}`);
