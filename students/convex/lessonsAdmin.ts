// Admin functions for the lesson queue & study vault. BUILD_SPEC_LESSONS.md §6, §9, §10.

import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./adminGuard";
import { cefrForEngooLevel, isEngooLevel } from "./lib/engooLevels";
import { canonicalEngooUrl } from "./lib/lessons";

const poolValidator = v.union(v.literal("class"), v.literal("vault"));

async function hasLogsForLesson(ctx: QueryCtx | MutationCtx, lessonId: Id<"lessons">) {
  return (await ctx.db.query("lessonLogs").withIndex("by_lesson", (q) => q.eq("lessonId", lessonId)).first()) !== null;
}

async function trackLessons(ctx: QueryCtx | MutationCtx, trackId: Id<"lessonTracks">) {
  return await ctx.db
    .query("lessons")
    .withIndex("by_track_position", (q) => q.eq("trackId", trackId))
    .collect();
}

// ---------------------------------------------------------------------
// Tracks
// ---------------------------------------------------------------------

export const listTracks = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const tracks = await ctx.db.query("lessonTracks").collect();
    const out = [];
    for (const t of tracks) {
      const lessons = await trackLessons(ctx, t._id);
      out.push({
        ...t,
        cefr: cefrForEngooLevel(t.engooLevel),
        lessonCount: lessons.filter((l) => l.active).length,
        inactiveLessonCount: lessons.filter((l) => !l.active).length,
      });
    }
    return out.sort(
      (a, b) =>
        a.pool.localeCompare(b.pool) ||
        a.courseName.localeCompare(b.courseName) ||
        a.sortOrder - b.sortOrder ||
        a.name.localeCompare(b.name)
    );
  },
});

export const upsertTrack = mutation({
  args: {
    trackId: v.optional(v.id("lessonTracks")),
    name: v.string(),
    courseName: v.string(),
    engooLevel: v.number(),
    pool: poolValidator,
    sequenced: v.boolean(),
    sortOrder: v.number(),
    active: v.boolean(),
  },
  handler: async (ctx, { trackId, ...fields }) => {
    await requireAdmin(ctx);
    const name = fields.name.trim();
    const courseName = fields.courseName.trim();
    if (!name || !courseName) throw new ConvexError("Track name and course are required.");
    if (!isEngooLevel(fields.engooLevel)) throw new ConvexError("Engoo level must be 1 to 10.");
    const clash = (await ctx.db.query("lessonTracks").collect()).find(
      (t) => t.name.toLowerCase() === name.toLowerCase() && t._id !== trackId
    );
    if (clash) throw new ConvexError(`There's already a track called "${clash.name}".`);
    const values = { ...fields, name, courseName };
    if (trackId) {
      if (!(await ctx.db.get(trackId))) throw new ConvexError("Track not found.");
      await ctx.db.patch(trackId, values);
      return trackId;
    }
    return await ctx.db.insert("lessonTracks", { ...values, createdAt: Date.now() });
  },
});

// Tracks or lessons with logs are deactivated, never deleted, so teachers'
// Archives keep their history (§8 rules).
export const deleteTrack = mutation({
  args: { trackId: v.id("lessonTracks") },
  handler: async (ctx, { trackId }) => {
    await requireAdmin(ctx);
    const track = await ctx.db.get(trackId);
    if (!track) throw new ConvexError("Track not found.");
    const lessons = await trackLessons(ctx, trackId);
    for (const l of lessons) {
      if (await hasLogsForLesson(ctx, l._id)) {
        await ctx.db.patch(trackId, { active: false });
        return "deactivated" as const;
      }
    }
    for (const l of lessons) await ctx.db.delete(l._id);
    await ctx.db.delete(trackId);
    return "deleted" as const;
  },
});

// ---------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------

export const listLessons = query({
  args: { trackId: v.id("lessonTracks") },
  handler: async (ctx, { trackId }) => {
    await requireAdmin(ctx);
    const lessons = await trackLessons(ctx, trackId);
    const out = [];
    for (const l of lessons) {
      const logCount = (await ctx.db.query("lessonLogs").withIndex("by_lesson", (q) => q.eq("lessonId", l._id)).collect())
        .length;
      out.push({ ...l, logCount });
    }
    return out;
  },
});

// For the import preview: which of these URLs already exist, and where.
export const lookupUrls = query({
  args: { urls: v.array(v.string()) },
  handler: async (ctx, { urls }) => {
    await requireAdmin(ctx);
    const out: Record<string, { trackId: Id<"lessonTracks">; trackName: string }> = {};
    for (const url of urls) {
      const lesson = await ctx.db.query("lessons").withIndex("by_url", (q) => q.eq("engooUrl", url)).first();
      if (!lesson) continue;
      const track = await ctx.db.get(lesson.trackId);
      out[url] = { trackId: lesson.trackId, trackName: track?.name ?? "(deleted track)" };
    }
    return out;
  },
});

interface LessonRow {
  position: number;
  title: string;
  engooUrl: string;
}

// Checks one row; returns the cleaned row plus any problems. `seen` catches
// a URL that appears twice in the same import.
function checkLessonRow(r: LessonRow, line: string, seen: Set<string>, errors: string[]): LessonRow {
  const url = canonicalEngooUrl(r.engooUrl);
  const title = r.title.trim();
  if (!url) errors.push(`${line}: not an Engoo lesson URL.`);
  else if (seen.has(url)) errors.push(`${line}: the same URL appears twice.`);
  if (!title) errors.push(`${line}: title is missing.`);
  if (!Number.isInteger(r.position) || r.position < 1) errors.push(`${line}: position must be a whole number from 1.`);
  if (url) seen.add(url);
  return { position: r.position, title, engooUrl: url ?? "" };
}

// Upsert by URL: re-importing updates titles and positions without
// duplicating rows. A URL that already belongs to a DIFFERENT track is
// refused, so a lesson can't slip from one pool into the other. Throws
// (rolling back the whole mutation) if any row is refused.
async function upsertLessons(ctx: MutationCtx, rows: (LessonRow & { trackId: Id<"lessonTracks"> })[]) {
  const errors: string[] = [];
  const existing = new Map<string, Doc<"lessons">>();
  for (const r of rows) {
    const found = await ctx.db.query("lessons").withIndex("by_url", (q) => q.eq("engooUrl", r.engooUrl)).first();
    if (!found) continue;
    existing.set(r.engooUrl, found);
    if (found.trackId !== r.trackId) {
      const other = await ctx.db.get(found.trackId);
      errors.push(`"${r.title}" is already in another track (${other?.name ?? "unknown"}).`);
    }
  }
  if (errors.length) throw new ConvexError(errors.join(" "));

  let inserted = 0;
  let updated = 0;
  for (const { trackId, ...r } of rows) {
    const found = existing.get(r.engooUrl);
    if (found) {
      await ctx.db.patch(found._id, { title: r.title, position: r.position });
      updated++;
    } else {
      await ctx.db.insert("lessons", { trackId, ...r, active: true, createdAt: Date.now() });
      inserted++;
    }
  }
  return { inserted, updated };
}

const lessonRowValidator = v.object({ position: v.number(), title: v.string(), engooUrl: v.string() });

// One track at a time: position, title, URL.
export const importLessons = mutation({
  args: { trackId: v.id("lessonTracks"), rows: v.array(lessonRowValidator) },
  handler: async (ctx, { trackId, rows }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(trackId))) throw new ConvexError("Track not found.");
    const errors: string[] = [];
    const seen = new Set<string>();
    const clean = rows.map((r, i) => checkLessonRow(r, `Row ${i + 1}`, seen, errors));
    if (errors.length) throw new ConvexError(errors.join(" "));
    return await upsertLessons(ctx, clean.map((r) => ({ ...r, trackId })));
  },
});

// Whole catalogue (engoo-lessons.csv): every row names its track, course,
// Engoo level and pool. Tracks are matched by name; a missing one is created
// from the file (unsequenced, active, in file order within its course). An
// existing track keeps its settings — only its lessons are updated.
export const importCatalogue = mutation({
  args: {
    rows: v.array(
      v.object({
        track: v.string(),
        courseName: v.string(),
        engooLevel: v.number(),
        pool: poolValidator,
        position: v.number(),
        title: v.string(),
        engooUrl: v.string(),
      })
    ),
  },
  handler: async (ctx, { rows }) => {
    await requireAdmin(ctx);
    const errors: string[] = [];
    const seen = new Set<string>();
    // Each new track's settings, from its first row; later rows must agree.
    const fileTracks = new Map<string, { name: string; courseName: string; engooLevel: number; pool: "class" | "vault" }>();
    const clean = rows.map((r, i) => {
      const line = `Row ${i + 2}`; // +1 for the header, +1 for 1-based
      const name = r.track.trim();
      const courseName = r.courseName.trim();
      if (!name || !courseName) errors.push(`${line}: track and course are required.`);
      if (!isEngooLevel(r.engooLevel)) errors.push(`${line}: Engoo level must be 1 to 10.`);
      const key = name.toLowerCase();
      const first = fileTracks.get(key);
      if (!first) fileTracks.set(key, { name, courseName, engooLevel: r.engooLevel, pool: r.pool });
      else if (first.courseName !== courseName || first.engooLevel !== r.engooLevel || first.pool !== r.pool)
        errors.push(`${line}: "${name}" has a different course, level or pool from its earlier rows.`);
      return { key, ...checkLessonRow(r, line, seen, errors) };
    });
    if (errors.length) throw new ConvexError(errors.join(" "));

    const byName = new Map((await ctx.db.query("lessonTracks").collect()).map((t) => [t.name.toLowerCase(), t._id]));
    const orderInCourse = new Map<string, number>();
    let tracksCreated = 0;
    for (const [key, t] of fileTracks) {
      const sortOrder = (orderInCourse.get(t.courseName) ?? 0) + 1;
      orderInCourse.set(t.courseName, sortOrder);
      if (byName.has(key)) continue;
      const id = await ctx.db.insert("lessonTracks", { ...t, sequenced: false, sortOrder, active: true, createdAt: Date.now() });
      byName.set(key, id);
      tracksCreated++;
    }

    const result = await upsertLessons(ctx, clean.map(({ key, ...r }) => ({ ...r, trackId: byName.get(key)! })));
    return { ...result, tracksCreated, tracksTotal: fileTracks.size };
  },
});

export const setLessonActive = mutation({
  args: { lessonId: v.id("lessons"), active: v.boolean() },
  handler: async (ctx, { lessonId, active }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(lessonId))) throw new ConvexError("Lesson not found.");
    await ctx.db.patch(lessonId, { active });
  },
});

export const deleteLesson = mutation({
  args: { lessonId: v.id("lessons") },
  handler: async (ctx, { lessonId }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(lessonId))) throw new ConvexError("Lesson not found.");
    if (await hasLogsForLesson(ctx, lessonId)) {
      await ctx.db.patch(lessonId, { active: false });
      return "deactivated" as const;
    }
    await ctx.db.delete(lessonId);
    return "deleted" as const;
  },
});

// ---------------------------------------------------------------------
// Logs & usage
// ---------------------------------------------------------------------

export const listTeachers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const teachers = await ctx.db
      .query("people")
      .withIndex("by_role", (q) => q.eq("role", "teacher"))
      .collect();
    return teachers
      .filter((p) => p.approvalStatus === "approved")
      .map((p) => ({ _id: p._id, name: p.name, email: p.email, claimed: p.claimedAt !== undefined }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const listLogs = query({
  args: {
    teacherId: v.optional(v.id("people")),
    courseName: v.optional(v.string()),
    trackId: v.optional(v.id("lessonTracks")),
    from: v.optional(v.string()), // "YYYY-MM-DD", inclusive
    to: v.optional(v.string()),
  },
  handler: async (ctx, f) => {
    await requireAdmin(ctx);
    const logs = await ctx.db.query("lessonLogs").collect();
    const cache = new Map<string, Doc<"people"> | Doc<"lessons"> | Doc<"lessonTracks"> | null>();
    async function get<T extends Doc<"people"> | Doc<"lessons"> | Doc<"lessonTracks">>(id: Id<"people" | "lessons" | "lessonTracks">) {
      if (!cache.has(id)) cache.set(id, await ctx.db.get(id));
      return cache.get(id) as T | null;
    }
    const rows = [];
    for (const log of logs) {
      if (f.teacherId && log.teacherId !== f.teacherId) continue;
      if (f.trackId && log.trackId !== f.trackId) continue;
      if (f.from && log.taughtOn < f.from) continue;
      if (f.to && log.taughtOn > f.to) continue;
      const track = await get<Doc<"lessonTracks">>(log.trackId);
      if (f.courseName && track?.courseName !== f.courseName) continue;
      const teacher = await get<Doc<"people">>(log.teacherId);
      const lesson = await get<Doc<"lessons">>(log.lessonId);
      rows.push({
        _id: log._id,
        taughtOn: log.taughtOn,
        createdAt: log.createdAt,
        teacherName: teacher?.name ?? "(deleted)",
        courseName: track?.courseName ?? "",
        trackName: track?.name ?? "(deleted track)",
        engooLevel: track?.engooLevel ?? null,
        cefr: track ? cefrForEngooLevel(track.engooLevel) : null,
        lessonTitle: lesson?.title ?? "(deleted lesson)",
        engooUrl: lesson?.engooUrl ?? "",
      });
    }
    return rows.sort((a, b) => b.taughtOn.localeCompare(a.taughtOn) || b.createdAt - a.createdAt);
  },
});

export const deleteLog = mutation({
  args: { logId: v.id("lessonLogs") },
  handler: async (ctx, { logId }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(logId))) throw new ConvexError("Log not found.");
    await ctx.db.delete(logId);
  },
});

// For each active class track: how many lessons each teacher who has
// started it has left. Lets Bret see who's about to run out.
export const usageSummary = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const tracks = (await ctx.db.query("lessonTracks").withIndex("by_pool", (q) => q.eq("pool", "class")).collect())
      .filter((t) => t.active)
      .sort((a, b) => a.courseName.localeCompare(b.courseName) || a.sortOrder - b.sortOrder);
    const logs = await ctx.db.query("lessonLogs").collect();
    const teacherNames = new Map<string, string>();
    const out = [];
    for (const track of tracks) {
      const activeIds = new Set((await trackLessons(ctx, track._id)).filter((l) => l.active).map((l) => l._id as string));
      const taughtByTeacher = new Map<string, Set<string>>();
      for (const log of logs) {
        if (log.trackId !== track._id || !activeIds.has(log.lessonId)) continue;
        const set = taughtByTeacher.get(log.teacherId) ?? new Set<string>();
        set.add(log.lessonId);
        taughtByTeacher.set(log.teacherId, set);
      }
      const teachers = [];
      for (const [teacherId, taught] of taughtByTeacher) {
        if (!teacherNames.has(teacherId)) {
          const p = await ctx.db.get(teacherId as Id<"people">);
          teacherNames.set(teacherId, p?.name ?? "(deleted)");
        }
        teachers.push({ teacherName: teacherNames.get(teacherId)!, taught: taught.size, left: activeIds.size - taught.size });
      }
      out.push({
        trackId: track._id,
        trackName: track.name,
        cefr: cefrForEngooLevel(track.engooLevel),
        total: activeIds.size,
        teachers: teachers.sort((a, b) => a.left - b.left),
      });
    }
    return out;
  },
});
