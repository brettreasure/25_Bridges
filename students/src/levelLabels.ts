// English + second-language strings for the public /level form
// (BUILD_SPEC_LEVELS.md §6).
//
// Same rule as src/labels.ts and src/portal/portalLabels.ts: `my` stays
// empty — and nothing renders for it — until a native speaker supplies or
// confirms it. Don't guess. The spec's two suggested Hakha Chin words
// ("Na min" for findName, "Ka lawm" for thankYou) are recorded in
// `suggestion` below for the reviewer, but never rendered.
//
// Note: the spec asks for Hakha Chin; the rest of this app's second
// language is currently Burmese (`my`). Kept the same field name so a
// later switch of the whole app's second language covers this file too.

export interface LevelLabel {
  en: string;
  my: string;
  suggestion?: string; // unconfirmed — for the native-speaker reviewer only
  status: "confirmed" | "placeholder";
}

export const levelLabels = {
  pageTitle: { en: "My English level", my: "", status: "placeholder" },
  classCode: { en: "Class code", my: "", status: "placeholder" },
  classCodeHint: { en: "Your teacher will tell you the code", my: "", status: "placeholder" },
  classCodeWrong: { en: "That code is not right. Ask your teacher.", my: "", status: "placeholder" },
  findName: { en: "Find your name", my: "", suggestion: "Na min (Hakha Chin, needs checking)", status: "placeholder" },
  findNameHint: { en: "Type the first letters of your name", my: "", status: "placeholder" },
  cantFind: { en: "I can't find my name", my: "", status: "placeholder" },
  typeFullName: { en: "Type your full name", my: "", status: "placeholder" },
  isThisYou: { en: "Is this you?", my: "", status: "placeholder" },
  alreadyHaveLevel: { en: "You already have a level:", my: "", status: "placeholder" },
  yesUpdate: { en: "Yes, this is me — update my level", my: "", status: "placeholder" },
  notMe: { en: "No, that's not me", my: "", status: "placeholder" },
  // Unused — the spec moved to a single badge list with no test-choice step.
  // Kept so the translation set matches BUILD_SPEC_LEVELS.md §6.
  whichTest: { en: "Which test did you do?", my: "", status: "placeholder" },
  chooseResult: { en: "Choose your result", my: "", status: "placeholder" },
  chooseResultHint: { en: "Choose the result you saw at the end of the test", my: "", status: "placeholder" },
  dontKnow: { en: "I don't know my result", my: "", status: "placeholder" },
  askTeacher: { en: "That's OK. Ask your teacher.", my: "", status: "placeholder" },
  save: { en: "Save", my: "", status: "placeholder" },
  back: { en: "Back", my: "", status: "placeholder" },
  thankYou: { en: "Thank you", my: "", suggestion: "Ka lawm (Hakha Chin, needs checking)", status: "placeholder" },
  teacherWillAdd: { en: "Your teacher will add your name.", my: "", status: "placeholder" },
  nextStudent: { en: "Next student", my: "", status: "placeholder" },
  notYouChange: { en: "Not you? Change", my: "", status: "placeholder" },
  errorTryAgain: { en: "Something went wrong. Please try again.", my: "", status: "placeholder" },
} as const satisfies Record<string, LevelLabel>;
