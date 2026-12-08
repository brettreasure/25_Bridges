# Build Spec — English Level Form (add-on)

For: Claude Code
Add-on to: `BUILD_SPEC.md`, `PRD.md`, `schema.ts` (same folder). Read those first; this spec assumes their stack, naming and rules.
Target app: **students.25bridges.org** (Vercel project `students-25bridges`, Vite + React + Convex).
_Prepared: 6 October 2026_

---

## 0. Before you start (Claude Code)

1. **The live code is the source of truth, not `schema.ts` in this folder.** The app has been built and deployed since that file was written. Open the real `convex/schema.ts` and existing pages, and fit this feature to what's actually there (field names, routing, auth helpers, styling, how `labels.ts` translations are stored). If something in this spec conflicts with the live code, follow the code and note the difference in your summary.
2. Check what already exists before building. For example, `/admin/people` may already have an "Add new" button. Don't duplicate it.
3. Make changes additively. Add new tables and optional fields only. Don't rename or remove anything existing, and don't touch existing data.

---

## 1. What this is

Students take the free **Cambridge English "Test your English"** online test (no login required). At the end it shows a result such as "A1 Movers" or "B1 Preliminary". This feature lets each student record that result against their name in the database, so Bret can sort students by CEFR level and build class lists and Zoom breakout groups.

**Context that shapes the design:**
- Students mostly share one phone or computer between several people, often in a group during a Zoom class.
- Most have **no email address**, so they can't log in. The form must work without an account.
- They are refugee minors. **The PRD's safeguarding rules apply in full.** The public side reveals the minimum possible about other students.
- Many are beginners. The form must be short, mostly visual, and bilingual (English + Hakha Chin).

---

## 2. The public page: `/level`

No login. Mobile-first, lightweight, one task per screen, big touch targets. Reuse the existing `/register` page's look, layout and bilingual label pattern (English label with Hakha Chin directly beneath, same style rules as `BUILD_SPEC.md` §8).

### Screen flow

**Screen A: Class code** (once per device session)
- One field: "Class code". Hint: "Your teacher will tell you the code."
- Bret says the code out loud in Zoom (e.g. "RICE"). It's case-insensitive, with surrounding whitespace trimmed.
- On a valid code, store it in `sessionStorage` (not `localStorage`) so the next student on the same device doesn't need to re-enter it. It clears when the browser tab closes.
- Invalid code: "That code is not right. Ask your teacher." Don't reveal whether a code exists, has expired, etc.
- If any later server call rejects the code (e.g. Bret changed it mid-class), drop back to Screen A.

**Screen B: Find your name**
- A type-ahead name field. Start searching after **2 characters**, with roughly a 300 ms debounce.
- Show **max 5 matches**, displaying **only the person's name** (plus nickname in brackets if set, to tell apart duplicates). Nothing else: no camp, age, level or photo.
- Matching: case-insensitive, accent/whitespace-normalised. Match against `name`, `nickname` and `aliases`; prefix matches on any word first, then contains-matches. Reuse the honorific-stripping normaliser from the CSV importer if it exists (`BUILD_SPEC.md` §2).
- Only **approved** people with **role = student** are searchable.
- Below the list, always visible once 2+ characters are typed: a link button **"I can't find my name"** → Screen B2.

**Screen B2: Can't find my name**
- One field: "Type your full name", then continue to Screen D (pick result). The submission goes to the `levelRequests` queue (§3), **not** into `people`. Bret resolves it in admin.

**Screen C: Is this you?** (only if the selected person already has a level)
- "Is this you? **Thang Lian**. You already have a level: **A1** (12 Sept 2026)."
- Two big buttons:
  - **"Yes, this is me — update my level"** → Screen D
  - **"No, that's not me"** → back to Screen B with the field cleared
- If the person has no level yet, skip Screen C and go straight to D. Still show the chosen name at the top of Screen D ("Thang Lian ✓") with a small "Not you? Change" link.

**Screen D: Choose your result**
1. "Choose your result." Shows **all eight result badges in one list**, in the order given in the table below. Badges are large, colour-coded by CEFR level, and labelled exactly as Cambridge's results screen words them. There is no separate "which test did you do?" step; one list is simpler for beginners.
2. **"I don't know my result"** link → a message: "That's OK. Ask your teacher." with a "Back" button. Saves nothing.
3. **Save** button, enabled once a badge is chosen.

**Screen E: Thank you**
- Big tick. "Thank you, Thang!" (first word of the name only). For a `levelRequests` entry: "Thank you! Your teacher will add your name."
- After **3 seconds**, auto-reset to a blank Screen B (code still remembered). Also show a "Next student" button that resets immediately.

### Reset & privacy rules (important)
- After every save, **clear all form state**: name, selection, test and result. Nothing about the previous student stays on screen or in memory.
- **Idle timeout:** if a screen after A sits untouched for 60 seconds, reset to blank Screen B.
- Never store student names, IDs or results in `localStorage`/`sessionStorage`/cookies. Only the class code goes in `sessionStorage`.
- No back-button leakage: use in-page state, not URL params, for the selected person.

### Cambridge result → CEFR mapping

Store this as data (e.g. `cambridgeResults.ts`), not hardcoded in components, so the wording can be fixed without touching logic.

| Test | Result badge (as shown by Cambridge) | Stored CEFR |
|---|---|---|
| Young Learners | Pre A1 Starters | `preA1` |
| Young Learners | A1 Movers | `A1` |
| Young Learners | A2 Flyers | `A2` |
| For Schools | A2 Key for Schools | `A2` |
| For Schools | B1 Preliminary for Schools | `B1` |
| For Schools | B2 First for Schools | `B2` |
| General English | A2 Key | `A2` |
| General English | B1 Preliminary | `B1` |
| General English | B2 First | `B2` |
| General English | C1 Advanced | `C1` |
| General English | C2 Proficiency | `C2` |

⚠️ **Verify before shipping:** take each of the three Cambridge tests once, note the exact result wording and which results each test can actually return, and adjust this table to match. The labels must look like what the student just saw on screen.

---

## 3. Data model changes

Add to the live `convex/schema.ts`. Adapt validator style to match the existing file.

```ts
// Shared CEFR validator
const cefr = v.union(
  v.literal("preA1"), v.literal("A1"), v.literal("A2"),
  v.literal("B1"), v.literal("B2"), v.literal("C1"), v.literal("C2")
);

// --- people: add two optional fields (denormalised for fast sort/filter)
currentLevel: v.optional(cefr),
currentLevelUpdatedAt: v.optional(v.number()), // epoch ms
// + index: .index("by_currentLevel", ["currentLevel"])

// --- levelRecords: history, never overwritten (same pattern as duolingoRecords)
levelRecords: defineTable({
  personId: v.id("people"),
  cefr: cefr,
  sourceTest: v.union(
    v.literal("cambridge_young_learners"),
    v.literal("cambridge_schools"),
    v.literal("cambridge_general"),
    v.literal("teacher_assessment"),
    v.literal("other")
  ),
  resultLabel: v.optional(v.string()), // e.g. "A1 Movers", exactly as picked
  testDate: v.string(),                // ISO "YYYY-MM-DD"
  entrySource: v.union(v.literal("self_form"), v.literal("admin")),
  recordedBy: v.optional(v.string()),  // admin identifier, or "self"
  verified: v.boolean(),               // self_form → false; admin entries → true
  verifiedBy: v.optional(v.string()),
  verifiedAt: v.optional(v.number()),
  supersededPreviousLevel: v.optional(cefr), // what currentLevel was before this entry
  notes: v.optional(v.string()),       // admin-only
  createdAt: v.number(),
}).index("by_person", ["personId"])
  .index("by_verified", ["verified"]),

// --- levelRequests: "I can't find my name" submissions, resolved by admin
levelRequests: defineTable({
  typedName: v.string(),
  cefr: cefr,
  sourceTest: v.string(),
  resultLabel: v.optional(v.string()),
  status: v.union(v.literal("pending"), v.literal("linked"),
                  v.literal("created"), v.literal("ignored")),
  resolvedPersonId: v.optional(v.id("people")),
  resolvedBy: v.optional(v.string()),
  resolvedAt: v.optional(v.number()),
  createdAt: v.number(),
}).index("by_status", ["status"]),

// --- appSettings: simple key/value (skip if an equivalent table exists)
appSettings: defineTable({
  key: v.string(),            // "levelFormCode"
  value: v.string(),
  updatedBy: v.optional(v.string()),
  updatedAt: v.number(),
}).index("by_key", ["key"]),
```

**Rule:** `people.currentLevel` always equals the `cefr` of that person's most recent `levelRecords` entry. Keep it in sync inside the same mutation whenever a record is added, deleted or reverted.

---

## 4. Convex functions

### Public (no auth), all **code-gated server-side**
Every public function takes `code` and checks it against `appSettings.levelFormCode` (normalised: trim + lowercase) **on the server, every call**. On mismatch, throw a generic error. Never rely on the client having passed Screen A.

- **`levelForm.checkCode({ code })`** → `{ ok: boolean }`
- **`levelForm.searchNames({ code, query })`**
  - `query.length < 2` → return `[]`.
  - Returns at most 5 items: `{ personId, displayName }` where `displayName` = name (+ " (nickname)" if set).
  - Approved students only. **Never return any other field.**
- **`levelForm.getExistingLevel({ code, personId })`** → `{ cefr, testDate } | null`
  - Approved students only. Returns only these two fields.
- **`levelForm.submitLevel({ code, personId, sourceTest, resultLabel, confirmOverwrite })`**
  - Server derives `cefr` from `resultLabel` + `sourceTest` using the mapping data. **Don't accept a CEFR value from the client.**
  - If the person already has a `currentLevel` and `confirmOverwrite !== true` → return `{ status: "needs_confirmation" }` and write nothing. (This guarantees the "Is this you?" step even if the UI is bypassed.)
  - Otherwise, insert `levelRecords` (`entrySource: "self_form"`, `recordedBy: "self"`, `verified: false`, `testDate`: today, `supersededPreviousLevel`: the old value), update `people.currentLevel` / `currentLevelUpdatedAt`, and return `{ status: "saved", firstName }`.
- **`levelForm.submitRequest({ code, typedName, sourceTest, resultLabel })`**
  - `typedName` trimmed, 2–100 chars. Insert into `levelRequests` with `status: "pending"`. Return `{ status: "saved" }`.

**Abuse limits:** use the Convex rate limiter component (`@convex-dev/rate-limiter`) or an equivalent. Suggested: a global cap on `searchNames` (e.g. 120/min) and on submissions (e.g. 30/min). Keep it simple. The class code is the main gate.

### Admin (behind existing admin auth)
- `levels.setFormCode({ code })`: set or change the class code.
- `levels.addRecord({ personId, cefr, sourceTest, resultLabel?, testDate, notes? })`: teacher entry, `verified: true`.
- `levels.verifyRecord({ recordId })`
- `levels.deleteRecord({ recordId })`: deletes and recomputes `currentLevel` from the remaining history (this is the "revert" action for a wrong self-entry).
- `levels.resolveRequest({ requestId, action: "link" | "create" | "ignore", personId? })`
  - **link**: add a `levelRecords` row for that person (unverified, `entrySource: "self_form"`) and append `typedName` to the person's `aliases` so they're found next time.
  - **create**: open the existing admin "add person" form pre-filled with `typedName`, then attach the level record to the new person.
  - **ignore**: mark ignored, keep the row for audit.
- `levels.listByLevel({ levels?: cefr[] })`, `levels.counts()`, `levels.exportCsv(...)`

Admin-only fields (`notes`, `verifiedBy`, etc.) must never be returned by public functions (`BUILD_SPEC.md` §11).

---

## 5. Admin changes

**`/admin/people`**
- New **Level** column: a coloured CEFR badge, with a small "unverified" dot when the latest record is self-reported and unverified. Show "—" if none.
- **Filter by level** (multi-select: Pre-A1 … C2, plus "No level") and **sort by level** (Pre-A1 lowest).
- **"Add new" button**, if not already present: opens the add-person form (`registrationSource: "admin"`, `approvalStatus: "approved"`, `role: "student"` default). It optionally includes an initial level, which creates a `levelRecords` entry with `entrySource: "admin"`.

**`/admin/people/:id`**
- A **Level history** table: date, CEFR, result label, test, source (self/teacher), verified, with actions **Verify** and **Delete**.
- An **Add level** form (teacher assessment).

**`/admin/levels`** (new page; add to the admin nav)
- **Summary:** a count of students per level (simple row of tiles is fine), plus "No level yet".
- **Class code:** shows the current code and a field to change it.
- **"Can't find my name" queue:** pending `levelRequests` with Link / Create / Ignore actions. Link uses a search box over people. Show a count badge in the admin nav when pending > 0.
- **Unverified entries:** recent self-reported records, with one-click Verify or Delete.
- **Class lists:** pick one or more levels to get a list of names, sorted by name. Include a **Print** view (clean print CSS: level heading, numbered names, nickname, camp) and **Export CSV**.
- **CSV columns:** `name, nickname, currentLevel, levelDate, resultLabel, sourceTest, verified, camp, town`. Respect the existing rule that `notes` is never exported to non-admins.

**Optional, phase 2: Room planner.** Choose levels plus a max group size, and it splits students into named groups ("1 – Beginner A", "2 – Beginner B" …). Printable, and exportable as CSV `room, name`. These names are what each shared device renames itself to in Zoom.

---

## 6. Bilingual labels (English + Hakha Chin)

Add these to the existing translations file (`labels.ts` or equivalent) using the same structure as the registration form. **Most Hakha Chin entries are blank on purpose.** The community leader will supply or check them. Don't invent translations.

**Graceful fallback (required):** if a Hakha Chin string is empty, show the English only. Don't show the key, a placeholder or an empty line. The form must be shippable before every translation arrives.

Confidence key: ✅ confirmed (from `BUILD_SPEC.md` §8) · ⚠️ suggested, needs checking · blank = needs translation.

| Key | English | Hakha Chin (Lai) | Status |
|---|---|---|---|
| pageTitle | My English level | | |
| classCode | Class code | | |
| classCodeHint | Your teacher will tell you the code | | |
| classCodeWrong | That code is not right. Ask your teacher. | | |
| findName | Find your name | Na min (?) | ⚠️ "min" = name ✅; "na" = your, needs checking |
| findNameHint | Type the first letters of your name | | |
| cantFind | I can't find my name | | |
| typeFullName | Type your full name | | |
| isThisYou | Is this you? | | |
| alreadyHaveLevel | You already have a level: | | |
| yesUpdate | Yes, this is me — update my level | | |
| notMe | No, that's not me | | |
| whichTest | Which test did you do? | | |
| chooseResult | Choose your result | | |
| chooseResultHint | Choose the result you saw at the end of the test | | |
| dontKnow | I don't know my result | | |
| askTeacher | That's OK. Ask your teacher. | | |
| save | Save | | |
| back | Back | | |
| thankYou | Thank you | Ka lawm | ⚠️ commonly cited, needs checking |
| teacherWillAdd | Your teacher will add your name. | | |
| nextStudent | Next student | | |
| notYouChange | Not you? Change | | |
| errorTryAgain | Something went wrong. Please try again. | | |

Test names and result badges ("Young Learners", "A1 Movers" etc.) stay in **English only**, so they match the Cambridge screen exactly.

---

## 7. Test checklist (complete before deploying)

Run against a dev/preview deployment with seeded **fake** students. Never test with real student data.

**Code gate**
- [ ] Wrong code → generic error. Correct code → Screen B.
- [ ] Calling `searchNames` / `submitLevel` directly with no code or a wrong code fails server-side.
- [ ] Changing the code in admin mid-session sends an open form back to Screen A on its next call.

**Search & privacy**
- [ ] 1 character → no results. 2+ → max 5 results.
- [ ] Results show name (+ nickname) only. Inspect the network response to confirm no other fields are returned.
- [ ] Pending, rejected, teacher, aide and guest records never appear.
- [ ] An alias and a nickname both find the right student.

**Overwrite protection**
- [ ] A student with an existing level gets the "Is this you?" screen showing level + date.
- [ ] "No, that's not me" returns to a cleared Screen B and saves nothing.
- [ ] Calling `submitLevel` without `confirmOverwrite` for a student with a level returns `needs_confirmation` and writes nothing.
- [ ] After "Yes, update": new history row added, old row still present, `currentLevel` updated, `supersededPreviousLevel` set.

**Mapping**
- [ ] Every badge saves the correct CEFR (check each row of the §2 table).
- [ ] The server ignores any CEFR value sent by the client.

**Reset**
- [ ] After save: thank-you screen, auto-reset at 3 s, all fields blank, previous name not visible anywhere.
- [ ] 60 s idle on any screen after A → blank Screen B.
- [ ] Nothing about students in localStorage/sessionStorage (check dev tools). Only the code is in sessionStorage.

**Can't find my name**
- [ ] Creates a `levelRequests` row and does **not** create a `people` row.
- [ ] Admin Link adds a level record and adds the typed name to that person's aliases. The name is then findable on `/level`.
- [ ] Admin Create opens a pre-filled add-person form. Ignore keeps the row as ignored.

**Admin**
- [ ] Level column, filter (including "No level") and sort work on `/admin/people`.
- [ ] Delete a level record → `currentLevel` recomputes to the previous entry (or empty).
- [ ] Class list print view and CSV export by level are correct. `notes` is absent from the CSV.

**Bilingual & mobile**
- [ ] Every label shows English + Hakha Chin where provided, and English only where blank (no empty gaps).
- [ ] Works on a small Android phone screen (≈360 px wide) and on a slow 3G throttle.

---

## 8. Build order

1. Schema additions + `appSettings` code + admin "set class code".
2. Public functions (§4) with server-side code gate, plus tests of the privacy rules.
3. `/level` page, Screens A–E, reset and idle logic, bilingual labels.
4. Admin: people-page level column/filter/sort, Add new, person level history.
5. `/admin/levels`: summary, queue, unverified list, class lists, print, CSV.
6. Run the §7 checklist, deploy, then tell Bret the URL and how to set the first class code.
7. (Optional) Room planner.

## 9. Things not to guess on

- Don't invent Hakha Chin translations. Leave them blank and use the English fallback.
- Don't let the public side return anything beyond the fields listed in §4.
- Don't overwrite or delete level history from the public side. It only ever adds rows.
- Don't create `people` rows from the public `/level` form.
- If the Cambridge result wording you see differs from §2, update the mapping data and mention it in your summary. Don't force the old labels.
