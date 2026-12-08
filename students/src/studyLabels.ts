// English + second-language strings for the public /study vault
// (BUILD_SPEC_LESSONS.md §11).
//
// Same rule and shape as src/levelLabels.ts: `my` stays empty — and nothing
// renders for it — until the community leader supplies a translation.
// Don't guess. Lesson titles stay in English, matching Engoo.

import type { LevelLabel } from "./levelLabels";

export const studyLabels = {
  studyTitle: { en: "Study by yourself", my: "", status: "placeholder" },
  studyIntro: { en: "Choose your level. Tap a lesson to open it.", my: "", status: "placeholder" },
  studyVisitedHint: { en: "✓ = you opened this lesson on this phone", my: "", status: "placeholder" },
  studyPreA1: { en: "Learn with your teacher first. Lessons for you are coming soon!", my: "", status: "placeholder" },
  studyEmpty: { en: "No lessons here yet.", my: "", status: "placeholder" },
  openLesson: { en: "Open lesson", my: "", status: "placeholder" },
} as const satisfies Record<string, LevelLabel>;
