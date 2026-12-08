// Engoo level → CEFR mapping. BUILD_SPEC_LESSONS.md §2.
//
// Engoo's Level Guide ties each level to a TOEIC Listening & Reading range;
// those ranges begin exactly on ETS's official TOEIC→CEFR minimum totals
// (A1 120, A2 225, B1 550, B2 785, C1 945). Every lesson's and track's CEFR
// is DERIVED from its Engoo level with this table — never stored, never
// hardcoded in a component. The About page table (../about.html, written by
// scripts/render-about-levels.ts) is rendered from this data too.

import { CEFR_LEVELS, type Cefr } from "./cambridgeResults";

export interface EngooLevel {
  level: number; // 1–10
  label: string; // Engoo's own name for the level
  toeic: string; // TOEIC L&R range
  cefr: Cefr;
}

export const ENGOO_LEVELS: EngooLevel[] = [
  { level: 1, label: "Beginner", toeic: "0–110", cefr: "preA1" },
  { level: 2, label: "Beginner", toeic: "120–175", cefr: "A1" },
  { level: 3, label: "Beginner", toeic: "180–220", cefr: "A1" },
  { level: 4, label: "Intermediate", toeic: "225–390", cefr: "A2" },
  { level: 5, label: "Intermediate", toeic: "395–545", cefr: "A2" },
  { level: 6, label: "Intermediate", toeic: "550–640", cefr: "B1" },
  { level: 7, label: "Advanced", toeic: "645–780", cefr: "B1" },
  { level: 8, label: "Advanced", toeic: "785–855", cefr: "B2" },
  { level: 9, label: "Proficient", toeic: "860–940", cefr: "B2" },
  { level: 10, label: "Proficient", toeic: "945–990", cefr: "C1" },
];

export const MIN_ENGOO_LEVEL = 1;
export const MAX_ENGOO_LEVEL = 10;

export function isEngooLevel(level: number): boolean {
  return ENGOO_LEVELS.some((l) => l.level === level);
}

export function cefrForEngooLevel(level: number): Cefr {
  const found = ENGOO_LEVELS.find((l) => l.level === level);
  if (!found) throw new Error(`Unknown Engoo level: ${level}`);
  return found.cefr;
}

// One row per CEFR level for the About page: which Engoo levels match it.
// No Engoo level reaches C2, so C2 students use the highest one.
export interface CefrEngooRow {
  cefr: Cefr;
  engooLevels: string; // "2–3", "10 (highest available)"
  engooLabel: string; // "Intermediate / Advanced"
}

export function cefrEngooRows(): CefrEngooRow[] {
  const highest = ENGOO_LEVELS[ENGOO_LEVELS.length - 1];
  return CEFR_LEVELS.map((cefr) => {
    const matches = ENGOO_LEVELS.filter((l) => l.cefr === cefr);
    if (matches.length === 0) {
      return { cefr, engooLevels: `${highest.level} (highest available)`, engooLabel: highest.label };
    }
    const first = matches[0].level;
    const last = matches[matches.length - 1].level;
    const labels = [...new Set(matches.map((l) => l.label))];
    return {
      cefr,
      engooLevels: first === last ? `${first}` : `${first}–${last}`,
      engooLabel: labels.join(" / "),
    };
  });
}
