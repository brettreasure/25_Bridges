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
