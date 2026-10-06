// Cambridge English "Test your English" result badges → CEFR level.
// See BUILD_SPEC_LEVELS.md §2. Kept as data (shared by the /level form and
// the server) so the wording can be fixed without touching logic — the
// labels must read exactly as Cambridge's results screen words them.
//
// ⚠️ NOT YET VERIFIED against the live Cambridge tests. Before relying on
// this, take each of the three tests once and adjust labels/rows to match
// what the results screen actually shows.

import { v, type Infer } from "convex/values";

export const CEFR_LEVELS = ["preA1", "A1", "A2", "B1", "B2", "C1", "C2"] as const;
export type Cefr = (typeof CEFR_LEVELS)[number];

export const cefrValidator = v.union(
  v.literal("preA1"),
  v.literal("A1"),
  v.literal("A2"),
  v.literal("B1"),
  v.literal("B2"),
  v.literal("C1"),
  v.literal("C2")
);

export const sourceTestValidator = v.union(
  v.literal("cambridge_young_learners"),
  v.literal("cambridge_schools"),
  v.literal("cambridge_general"),
  v.literal("teacher_assessment"),
  v.literal("other")
);
export type SourceTest = Infer<typeof sourceTestValidator>;

export const CEFR_DISPLAY: Record<Cefr, string> = {
  preA1: "Pre-A1",
  A1: "A1",
  A2: "A2",
  B1: "B1",
  B2: "B2",
  C1: "C1",
  C2: "C2",
};

export const SOURCE_TEST_DISPLAY: Record<SourceTest, string> = {
  cambridge_young_learners: "Young Learners",
  cambridge_schools: "For Schools",
  cambridge_general: "General English",
  teacher_assessment: "Teacher assessment",
  other: "Other",
};

export interface CambridgeResult {
  sourceTest: SourceTest;
  label: string; // exactly as shown by Cambridge
  cefr: Cefr;
}

// Display order on the /level form's "Choose your result" screen.
export const CAMBRIDGE_RESULTS: CambridgeResult[] = [
  { sourceTest: "cambridge_young_learners", label: "Pre A1 Starters", cefr: "preA1" },
  { sourceTest: "cambridge_young_learners", label: "A1 Movers", cefr: "A1" },
  { sourceTest: "cambridge_young_learners", label: "A2 Flyers", cefr: "A2" },
  { sourceTest: "cambridge_schools", label: "A2 Key for Schools", cefr: "A2" },
  { sourceTest: "cambridge_schools", label: "B1 Preliminary for Schools", cefr: "B1" },
  { sourceTest: "cambridge_schools", label: "B2 First for Schools", cefr: "B2" },
  { sourceTest: "cambridge_general", label: "A2 Key", cefr: "A2" },
  { sourceTest: "cambridge_general", label: "B1 Preliminary", cefr: "B1" },
  { sourceTest: "cambridge_general", label: "B2 First", cefr: "B2" },
  { sourceTest: "cambridge_general", label: "C1 Advanced", cefr: "C1" },
  { sourceTest: "cambridge_general", label: "C2 Proficiency", cefr: "C2" },
];

// Server-side source of truth: the public form sends the badge it picked,
// never a CEFR value. Returns null for anything not in the table.
export function findCambridgeResult(sourceTest: string, label: string): CambridgeResult | null {
  return CAMBRIDGE_RESULTS.find((r) => r.sourceTest === sourceTest && r.label === label) ?? null;
}
