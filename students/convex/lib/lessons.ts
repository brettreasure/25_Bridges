// Shared helpers for the lesson queue & study vault (BUILD_SPEC_LESSONS.md).
// Pure functions only — safe to import from the client too.

// "YYYY-MM-DD" in Australia/Perth. Perth is UTC+8 all year (no daylight
// saving), so a fixed offset is exact and doesn't depend on the runtime's
// time-zone data.
export function perthToday(now: number = Date.now()): string {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Engoo lesson URLs look like
//   https://engoo.com/app/lessons/<slug>/<id>
// Returns the canonical form (query string, hash and trailing slash
// stripped), or null if it isn't an Engoo lesson URL.
const ENGOO_LESSON_RE = /^https:\/\/engoo\.com\/app\/lessons\/[^/?#\s]+\/[^/?#\s]+$/;

export function canonicalEngooUrl(raw: string): string | null {
  const stripped = raw.trim().split(/[?#]/)[0].replace(/\/+$/, "");
  return ENGOO_LESSON_RE.test(stripped) ? stripped : null;
}

export const LESSON_POOLS = ["class", "vault"] as const;
export type LessonPool = (typeof LESSON_POOLS)[number];

// Most-used course — listed first and pre-selected on /lessons.
export const PRIMARY_COURSE = "English for Young Learners";

// When this many or fewer untaught lessons remain, /lessons warns the teacher.
export const RUNNING_LOW_AT = 5;

// Starter tracks (§10). Lessons are imported separately via /admin/lessons.
export interface SeedTrack {
  name: string;
  courseName: string;
  engooLevel: number;
  pool: LessonPool;
  sequenced: boolean;
}

function perLevel(courseName: string, levels: number[], pool: LessonPool): SeedTrack[] {
  return levels.map((engooLevel) => ({
    name: `${courseName} — Level ${engooLevel}`,
    courseName,
    engooLevel,
    pool,
    sequenced: false,
  }));
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const SEED_TRACKS: SeedTrack[] = [
  // Class pool — teacher queue
  ...range(1, 3).map((engooLevel) => ({
    name: `${PRIMARY_COURSE} — Level ${engooLevel}`,
    courseName: PRIMARY_COURSE,
    engooLevel,
    pool: "class" as const,
    sequenced: true, // Engoo: EYL Levels 1–3 must be done in order
  })),
  { name: "Life with Alex and Maya", courseName: "Life with Alex and Maya", engooLevel: 2, pool: "class", sequenced: false },
  {
    name: "Emily & Grandpa Gus Travel the World",
    courseName: "Emily & Grandpa Gus Travel the World",
    engooLevel: 4,
    pool: "class",
    sequenced: false,
  },
  ...perLevel("Elementary Reading Series", [3, 4], "class"),
  ...perLevel("Conversation", range(1, 7), "class"),
  // Vault pool — student self-study
  ...perLevel("Grammar", range(2, 8), "vault"),
  ...perLevel("Describing Pictures", range(4, 8), "vault"),
  ...perLevel("Pronunciation", [4], "vault"),
  ...perLevel("Vocabulary", [7], "vault"),
  ...perLevel("Daily News", range(4, 9), "vault"),
];
