# Build Spec — Lesson Queue, Study Vault & About-page Levels (add-on)

For: Claude Code
Add-on to: `BUILD_SPEC.md`, `PRD.md`, `schema.ts`, `BUILD_SPEC_LEVELS.md` (same folder). Read those first; this spec assumes their stack, naming and rules.
Target app: **students.25bridges.org** (Vercel project `students-25bridges`, Vite + React + Convex).
_Prepared: 2 November 2026_

---

## 0. Before you start (Claude Code)

1. **The live code is the source of truth, not the spec files.** Open the real `convex/schema.ts`, auth helpers, routing, existing pages (including the teacher profile page and any About page) and `labels.ts`, and fit this feature to them. If something here conflicts with the live code, follow the code and note the difference in your summary.
2. **Check whether `BUILD_SPEC_LEVELS.md` has been built yet.** This spec reuses its CEFR validator (`preA1 | A1 | A2 | B1 | B2 | C1 | C2`). If that validator already exists, import it. Don't define a second one.
3. Make changes additively. Add new tables and optional fields only. Don't rename or remove anything existing, and don't touch existing data.

---

## 1. What this is

25 Bridges streams students by **CEFR level** (set by the Cambridge test, see `BUILD_SPEC_LEVELS.md`) and teaches from the free **Engoo** lesson library (engoo.com/app/materials/en), which uses its own 1–10 scale. This feature has three parts:

1. **Lesson queue (teachers).** Teachers pick a course and level and get the next lesson *they* haven't taught yet. Opening a lesson with **Teach this** logs it automatically. Teachers never repeat a lesson with their class and never fill in a form.
2. **Study vault (students).** A public page of Engoo lessons, sorted by level, for students to do by themselves. These lessons are **never** in the teaching queue, so self-study can't clash with class lessons. Nothing is recorded.
3. **About page.** A short explanation of the CEFR/Engoo system and the level-matching table.

**Out of scope (deliberately, for now):**
- Class groups and rosters. We don't record which students are in which teacher's class. Attendance stays in Zoom.
- Students logging lessons. Students don't use the app to record anything about lessons.
- Copying Engoo content. We store **titles and links only**. Engoo's footer reads "No duplication without prior permission", so lesson text, images and audio stay on Engoo.

---

## 2. Engoo → CEFR mapping (reference data)

Engoo's Level Guide (engoo.com/app/materials/levels) ties each level to a TOEIC Listening & Reading score range. Those ranges begin exactly on ETS's official TOEIC→CEFR minimum totals (A1 120, A2 225, B1 550, B2 785, C1 945), which gives this mapping:

| Engoo level | Engoo label | TOEIC L&R | CEFR |
|---|---|---|---|
| 1 | Beginner | 0–110 | Pre-A1 |
| 2 | Beginner | 120–175 | A1 |
| 3 | Beginner | 180–220 | A1 |
| 4 | Intermediate | 225–390 | A2 |
| 5 | Intermediate | 395–545 | A2 |
| 6 | Intermediate | 550–640 | B1 |
| 7 | Advanced | 645–780 | B1 |
| 8 | Advanced | 785–855 | B2 |
| 9 | Proficient | 860–940 | B2 |
| 10 | Proficient | 945–990 | C1 |

No Engoo level reaches C2. C2 students use Level 10.

Store this as data (e.g. `engooLevels.ts`) and derive every lesson's and track's CEFR from its Engoo level with it. Don't hardcode CEFR values in components. The About page (§7) renders its table from the same data.

---

## 3. Concepts

- **Track.** An ordered set of Engoo lessons at one Engoo level, e.g. "English for Young Learners — Level 1" or "Conversation — Level 4". Every track has:
  - `pool`: `"class"` (the teacher queue) or `"vault"` (student self-study). **A track belongs to exactly one pool.** That rule is what stops class lessons and self-study from overlapping.
  - `sequenced`: if true, lessons must be taught in order and the teacher sees only the next one. Engoo states that English for Young Learners Levels 1–3 must be done in order.
- **Lesson.** One Engoo lesson: title, Engoo URL, position in its track.
- **Lesson log.** One row each time a teacher clicks **Teach this**: teacher, lesson, track, date. **Each teacher has their own queue.** "Already taught" means already taught *by that teacher*. Another teacher's history doesn't affect it.
  - Why per teacher: there are no groups yet, and two teachers may run the same level at once. A shared queue would make each class skip the other's lessons and break the order of sequenced tracks. For now, a teacher stands in for a class.
  - Accepted trade-off: a student who changes teachers may occasionally see a lesson twice.

---

## 4. Teacher side

### Entry point
- A **Lessons** button at the **top right of the teacher's profile page** opens `/lessons`.
- Use the existing auth. Only people the existing code treats as teachers (and admins) can see it. Check how the live code identifies teachers before building, and don't create a new role system.

### `/lessons` flow
**Step 1: Choose a course.** Big cards, one per course that has active `class` tracks. Put **English for Young Learners first and pre-selected**, since it's the most used.

**Step 2: Choose a level.** List the course's tracks. Each track shows its name, its CEFR badge (same colours as the levels feature), the Engoo level number, and "*n* of *m* taught" for this teacher. Remember the teacher's last choice of course and track in `localStorage` (a teacher's own convenience, not student data, so it's allowed) and open there next time.

**Step 3: The queue.**
- **Sequenced track:** show **"Next up"**, the lowest-position lesson this teacher hasn't taught, as one large card. Below it, show the following 3 lessons faded, so the teacher can see what's coming.
- **Unsequenced track:** list every lesson this teacher hasn't taught, in track order.
- Each lesson card has two actions:
  - **Preview** opens the Engoo URL in a new tab. **Records nothing.** Teachers use this to prepare.
  - **Teach this** opens the Engoo URL in a new tab **and** writes a lesson log.
    - Call `window.open` synchronously in the click handler, *then* call the mutation. That way pop-up blockers don't eat the tab. If the mutation fails, show a small error with a "Try again" button that logs without reopening.
    - Idempotent: if this teacher already logged this lesson today, don't create a second row.
- **Undo.** After Teach this, show a toast: "Logged: *lesson title*. Undo". In the **Archive**, any log from **today** also has an Undo button. Undo deletes the log, and the lesson goes back into the queue. Logs from earlier days can't be undone by teachers (admins can delete them, see §6).
- **Running low:** when 5 or fewer untaught lessons remain in a track, show a banner: "Only *n* lessons left at this level. Ask Bret about the next track." When none remain: "You've taught every lesson in this track 🎉" plus a list of the other `class` tracks with the same CEFR level.

### Archive
- An **Archive** tab on `/lessons` lists the teacher's own logs, newest first: date, course, track, CEFR badge, lesson title. Each row has a **Review** link, which opens the Engoo URL like Preview and records nothing.
- Filter by course and track. No pagination needed until a teacher has more than 200 rows; after that, use simple "Load more".

---

## 5. Student side: Study vault `/study`

- **Public, no login, no class code.** It only links to Engoo's free public materials, and it shows no student data at all.
- Level tabs: **Pre-A1, A1, A2, B1, B2, C1** (C2 students use C1). Under each tab, list the active `vault` tracks for that CEFR level, then their lessons in order: title plus a large tap target.
- Students probably don't know their CEFR level by heart, so the tab labels should be big and colour-coded to match the badges they picked on `/level`.
- **Pre-A1 tab:** show a friendly message instead of lessons: "Learn with your teacher first. Lessons for you are coming soon!" (Pre-A1 learners need a teacher. Admins can still add Pre-A1 vault tracks later, and the page shows them automatically if they exist.)
- **Visited links:** each lesson is a **plain `<a href="engoo URL" target="_blank" rel="noopener">`**, not a button with a JS handler, so the browser's `:visited` styling works. Style visited links clearly: a ✓ before the title plus a muted colour, and not by colour alone, for accessibility. Notes:
  - `:visited` only allows colour changes. Draw the ✓ as an inline SVG that sits in every link with `fill: transparent`, then turn it on with `a:visited svg { fill: <colour> }`. Confirm this renders in Chrome and Android WebView.
  - Visited state belongs to one browser on one device. On shared devices, students see each other's clicks. That's accepted.
- **No tracking at all.** No click logging, no analytics events on vault links, nothing written to the database or storage.
- Bilingual labels (English + Hakha Chin) using the existing pattern and the English-only fallback from `BUILD_SPEC_LEVELS.md` §6. Lesson titles stay in English, matching Engoo.

---

## 6. Admin: `/admin/lessons` (add to admin nav)

- **Tracks:** a table with name, course, Engoo level, CEFR (derived), pool (class/vault, editable), sequenced (editable), active (editable), lesson count. Moving a track between pools is allowed but needs a confirmation: "Moving this track to the Study vault means teachers won't see it, and students may already have done these lessons."
- **Import lessons:** for a chosen track, paste rows of `position <TAB> title <TAB> engoo URL` (or upload the same as CSV).
  - Validate that each URL matches `https://engoo.com/app/lessons/<slug>/<id>`. Strip query strings before saving (e.g. `?category_id=…&course_id=…`).
  - Upsert by URL, so re-importing a track updates titles and positions without duplicating rows.
  - Show a preview of the parsed rows before saving.
- **Lesson log:** every teacher's logs, filterable by teacher, course, track and date range. Admins can delete any log. Export CSV: `date, teacher, course, track, engooLevel, cefr, lessonTitle, engooUrl`.
- **Usage summary (simple):** for each `class` track, how many lessons each teacher has left. This is how Bret sees who's about to run out.

---

## 7. About page: levels section

Find the existing About page. If there's none, create `/about` and link it from the site's main nav or footer, following the live code's pattern. Add this section, with the table rendered from the `engooLevels` data (§2), styled like the rest of the site, and using CEFR badge colours in the CEFR column.

> ### How we set levels
>
> 25 Bridges uses the **Common European Framework of Reference for Languages (CEFR)** to describe each student's English level, from **Pre-A1** (just starting) through A1, A2, B1, B2 and C1 to **C2** (mastery). CEFR is the international standard used by Cambridge, IELTS, schools and employers around the world, so a 25 Bridges level means the same thing anywhere a student goes next. Students find their level by taking the free Cambridge English online test, and they retest from time to time to move up. Their test results, not the number of lessons they've done, decide their level.
>
> Our lessons come from **Engoo**, which publishes free, high-quality English lesson materials on its own scale of Level 1 to Level 10. Engoo links each of its levels to TOEIC test scores, and the official TOEIC-to-CEFR scores line up exactly with Engoo's level boundaries. That lets us match every Engoo lesson to a CEFR level, as shown below. Engoo's own labels don't match CEFR's: Engoo calls Levels 4 and 5 "Intermediate", but on the CEFR scale they are A2 (basic). We always go by the CEFR level.

Then the table:

| CEFR level | Engoo levels | Engoo's label |
|---|---|---|
| Pre-A1 | 1 | Beginner |
| A1 | 2–3 | Beginner |
| A2 | 4–5 | Intermediate |
| B1 | 6–7 | Intermediate / Advanced |
| B2 | 8–9 | Advanced / Proficient |
| C1 | 10 | Proficient |
| C2 | 10 (highest available) | Proficient |

Under the table, in small text: "Sources: Engoo Level Guide; ETS, *Mapping the TOEIC® Tests on the CEFR*." Link each to its URL (§11).

The About page is English only (it's for teachers, partners and funders). Hakha Chin isn't required here.

---

## 8. Data model changes

Add to the live `convex/schema.ts`. Adapt validator style to match the existing file. Reuse the existing `cefr` validator.

```ts
// --- lessonTracks
lessonTracks: defineTable({
  name: v.string(),             // "English for Young Learners — Level 1"
  courseName: v.string(),       // "English for Young Learners"
  engooLevel: v.number(),       // 1–10. CEFR is DERIVED from this via engooLevels.ts, not stored
  pool: v.union(v.literal("class"), v.literal("vault")),
  sequenced: v.boolean(),
  sortOrder: v.number(),        // display order within the course
  active: v.boolean(),
  createdAt: v.number(),
}).index("by_pool", ["pool"])
  .index("by_course", ["courseName"]),

// --- lessons
lessons: defineTable({
  trackId: v.id("lessonTracks"),
  position: v.number(),         // 1-based order within the track
  title: v.string(),
  engooUrl: v.string(),         // canonical, query string stripped; unique
  active: v.boolean(),
  createdAt: v.number(),
}).index("by_track_position", ["trackId", "position"])
  .index("by_url", ["engooUrl"]),

// --- lessonLogs
lessonLogs: defineTable({
  teacherId: v.id("people"),    // or whatever the live code uses for teacher identity
  lessonId: v.id("lessons"),
  trackId: v.id("lessonTracks"),// denormalised for fast per-track queries
  taughtOn: v.string(),         // "YYYY-MM-DD" in Australia/Perth time
  createdAt: v.number(),
  // groupId: v.optional(...)   // NOT now. Reserved for when class groups exist
}).index("by_teacher_track", ["teacherId", "trackId"])
  .index("by_teacher_date", ["teacherId", "taughtOn"])
  .index("by_lesson", ["lessonId"]),
```

**Rules**
- A lesson counts as "taught" for a teacher if any `lessonLogs` row exists with that `teacherId` and `lessonId`.
- Before deleting a lesson or track, check for logs. If any exist, set `active: false` instead of deleting, so history is preserved. Inactive lessons disappear from queues and the vault but stay in the Archive.
- Work out `taughtOn` on the server in **Australia/Perth** time, not the browser's.

---

## 9. Convex functions

### Teacher (behind existing auth, teacher or admin only)
- `lessons.listCourses()`: courses with ≥1 active `class` track.
- `lessons.listTracks({ courseName })`: tracks with `{ taughtCount, totalCount }` for the calling teacher.
- `lessons.getQueue({ trackId })`: for sequenced tracks `{ next, upcoming[3] }`, for unsequenced tracks the full untaught list, plus `remaining`.
- `lessons.teach({ lessonId })`: inserts a log (idempotent per teacher + lesson + day). Returns `{ logId }`. The teacher comes from the session, **never from the client**.
- `lessons.undo({ logId })`: only the log's own teacher, only if `taughtOn` is today.
- `lessons.archive({ courseName?, trackId?, cursor? })`: the calling teacher's own logs only.

### Public (no auth)
- `study.listVault()`: active `vault` tracks and active lessons, grouped by derived CEFR. Returns only `{ cefr, trackName, lessons: [{ title, engooUrl }] }`. **No IDs needed and no teacher or student data.**

### Admin
- `lessonsAdmin.upsertTrack(...)`, `lessonsAdmin.importLessons({ trackId, rows })`, `lessonsAdmin.setLessonActive(...)`, `lessonsAdmin.listLogs({ filters })`, `lessonsAdmin.deleteLog({ logId })`, `lessonsAdmin.exportLogsCsv(...)`, `lessonsAdmin.usageSummary()`.

---

## 10. Seed data

Create these tracks. Lesson counts were checked on Engoo on 2 Nov 2026; treat them as a cross-check for the import, not as data.

### Class pool (teacher queue)
| Track | Engoo level | CEFR | Lessons | Sequenced |
|---|---|---|---|---|
| English for Young Learners — Level 1 | 1 | Pre-A1 | 50 | ✅ |
| English for Young Learners — Level 2 | 2 | A1 | 30 | ✅ |
| English for Young Learners — Level 3 | 3 | A1 | 10 | ✅ |
| Life with Alex and Maya | 2 | A1 | 20 | — |
| Emily & Grandpa Gus Travel the World | 4 | A2 | 20 | — |
| Elementary Reading Series (one track per Engoo level, 3 and 4) | 3, 4 | A1, A2 | check | — |
| Conversation (one track per Engoo level, 1–7) | 1–7 | Pre-A1 – B1 | check | — |

Why Elementary Reading and Conversation are in the class pool: at two classes a week, an A2 class would finish Emily & Gus (20 lessons) in about 10 weeks. These give teachers somewhere to go next.

### Vault pool (student self-study)
| Course | Engoo levels | CEFR |
|---|---|---|
| Grammar | 2–8 | A1 – B2 |
| Describing Pictures | 4–8 | A2 – B2 |
| Pronunciation | 4 | A2 |
| Vocabulary | 7 | B1 |
| Daily News (a curated selection, refreshed by admin; Engoo adds new lessons daily) | 4–9 | A2 – B2 |

Create one track per course per Engoo level. Where Engoo splits a course into sub-series, keep their order and names.

### Filling the tracks with lessons
Engoo's library is a JavaScript app, so lesson URLs can't be read from plain HTML. **Don't call Engoo's private API.** Pick one of these, in order of preference:
1. **Bret (or a helper) builds the import rows by hand.** Open each course page on engoo.com, click "Show more", open each lesson, and copy the title and URL into the §6 import format. Build the import UI first so this can start straight away.
2. If Bret explicitly asks for it, use a browser to step through Engoo's public course pages the way a person would (clicking each lesson to read its URL) and produce the import file for him to review. Don't import without his review.

Each lesson URL looks like:
`https://engoo.com/app/lessons/english-for-young-learners-level-1-english-for-young-learners-the-alphabet-a-to-m/WVJYFvukEe6sif_Q9RZpHA`
(Strip any `?category_id=…&course_id=…` query string.)

---

## 11. Bilingual labels (students' Study vault only)

Add to `labels.ts` using the existing structure. **Leave Hakha Chin blank.** The community leader will supply translations, and the English-only fallback applies.

| Key | English | Hakha Chin (Lai) |
|---|---|---|
| studyTitle | Study by yourself | |
| studyIntro | Choose your level. Tap a lesson to open it. | |
| studyVisitedHint | ✓ = you opened this lesson on this phone | |
| studyPreA1 | Learn with your teacher first. Lessons for you are coming soon! | |
| studyEmpty | No lessons here yet. | |
| openLesson | Open lesson | |

Teacher pages (`/lessons`) and admin pages are English only.

**Reference URLs** (About page sources, §7):
- Engoo Level Guide: https://engoo.com/app/materials/levels?language=en
- ETS, Mapping the TOEIC Tests on the CEFR: https://www.ets.org/pdfs/toeic/toeic-mapping-cefr-reference.pdf

---

## 12. Test checklist (complete before deploying)

Run against a dev/preview deployment with seeded **fake** teachers and a handful of real Engoo lesson URLs.

**Queue**
- [ ] Sequenced track shows only "Next up" plus 3 faded upcoming lessons. After Teach this, "Next up" moves on by one.
- [ ] Unsequenced track lists only lessons this teacher hasn't taught.
- [ ] Teacher A's logs don't affect Teacher B's queue.
- [ ] Preview opens Engoo and creates **no** log (check the database).
- [ ] Teach this opens Engoo in a new tab (not blocked by pop-up blockers in Chrome or Safari) and creates exactly one log. A second click the same day creates no duplicate.
- [ ] Undo on the toast and in the Archive (today only) removes the log and returns the lesson to the queue. Logs from earlier days have no Undo for teachers.
- [ ] Running-low banner at ≤5 lessons left. Track-complete message at 0, listing other class tracks at the same CEFR level.
- [ ] `teach` ignores any teacher ID sent by the client.
- [ ] `taughtOn` uses Perth time (test a click at 11:30 pm Perth).

**Pools**
- [ ] No `vault` lesson ever appears on `/lessons`. No `class` lesson ever appears on `/study`.
- [ ] Moving a track between pools asks for confirmation and takes effect on both pages.

**Study vault**
- [ ] Works logged out, with no class code.
- [ ] Opened lessons show ✓ and a muted colour after you come back to the page (Chrome desktop, Android Chrome, Safari iOS).
- [ ] The network tab shows no requests other than loading the vault list. No click tracking.
- [ ] Pre-A1 tab shows the friendly message when it has no vault tracks.
- [ ] Bilingual fallback works: English only, no empty gaps.
- [ ] Usable at ≈360 px wide and on a slow 3G throttle.

**Admin**
- [ ] Import validates URLs, strips query strings, previews rows, and upserts by URL (re-import doesn't duplicate).
- [ ] A lesson or track that has logs can only be deactivated, not deleted. Inactive lessons stay visible in the Archive.
- [ ] Log CSV export columns are correct. Usage summary shows lessons remaining per teacher per track.

**About page**
- [ ] The section and table render from `engooLevels.ts`. Source links work.

---

## 13. Build order

1. `engooLevels.ts` mapping data + About page section (§2, §7). Small and visible, so it can ship first.
2. Schema (§8) + admin tracks page + lesson import (§6), so Bret can start entering lessons.
3. Seed the tracks (§10).
4. Teacher `/lessons`: course → track → queue, Preview / Teach this / Undo, Archive. Plus the Lessons button on the profile page.
5. Public `/study` vault.
6. Admin log view, CSV export, usage summary.
7. Run the §12 checklist, deploy, then tell Bret the URLs and how to import lessons.

## 14. Things not to guess on

- Don't call Engoo's private API, and don't copy Engoo lesson content (text, images, audio). Store titles and links only.
- Don't invent Hakha Chin translations.
- Don't add groups, rosters or student lesson tracking. They're out of scope for now (§1).
- Don't record anything when a student opens a vault lesson.
- Don't make one queue shared across teachers. Queues are per teacher (§3).
- If the live teacher-identity model differs from `people` + role, follow the live code and note it in your summary.
