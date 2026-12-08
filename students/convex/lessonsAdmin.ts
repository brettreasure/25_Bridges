// Admin functions for the lesson queue & study vault. BUILD_SPEC_LESSONS.md §6, §9, §10.

import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./adminGuard";
import { cefrForEngooLevel, isEngooLevel } from "./lib/engooLevels";
import { SEED_TRACKS, canonicalEngooUrl } from "./lib/lessons";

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

// Creates the §10 starter tracks. Idempotent: skips any name that exists.
export const seedTracks = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const existing = new Set((await ctx.db.query("lessonTracks").collect()).map((t) => t.name.toLowerCase()));
    let created = 0;
    for (const t of SEED_TRACKS) {
      if (existing.has(t.name.toLowerCase())) continue;
      await ctx.db.insert("lessonTracks", { ...t, sortOrder: t.engooLevel, active: true, createdAt: Date.now() });
      created++;
    }
    return { created, skipped: SEED_TRACKS.length - created };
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

// Upsert by URL: re-importing a track updates titles and positions without
// duplicating rows. A URL that already belongs to a DIFFERENT track is
// refused, so a lesson can't slip from one pool into the other.
export const importLessons = mutation({
  args: {
    trackId: v.id("lessonTracks"),
    rows: v.array(v.object({ position: v.number(), title: v.string(), engooUrl: v.string() })),
  },
  handler: async (ctx, { trackId, rows }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(trackId))) throw new ConvexError("Track not found.");

    const errors: string[] = [];
    const seen = new Set<string>();
    const clean = rows.map((r, i) => {
      const url = canonicalEngooUrl(r.engooUrl);
      const title = r.title.trim();
      const line = `Row ${i + 1}`;
      if (!url) errors.push(`${line}: not an Engoo lesson URL.`);
      else if (seen.has(url)) errors.push(`${line}: the same URL appears twice.`);
      if (!title) errors.push(`${line}: title is missing.`);
      if (!Number.isInteger(r.position) || r.position < 1) errors.push(`${line}: position must be a whole number from 1.`);
      if (url) seen.add(url);
      return { position: r.position, title, engooUrl: url ?? "" };
    });
    if (errors.length) throw new ConvexError(errors.join(" "));

    for (const r of clean) {
      const existing = await ctx.db.query("lessons").withIndex("by_url", (q) => q.eq("engooUrl", r.engooUrl)).first();
      if (existing && existing.trackId !== trackId) {
        const other = await ctx.db.get(existing.trackId);
        errors.push(`"${r.title}" is already in another track (${other?.name ?? "unknown"}).`);
      }
    }
    if (errors.length) throw new ConvexError(errors.join(" "));

    let inserted = 0;
    let updated = 0;
    for (const r of clean) {
      const existing = await ctx.db.query("lessons").withIndex("by_url", (q) => q.eq("engooUrl", r.engooUrl)).first();
      if (existing) {
        await ctx.db.patch(existing._id, { title: r.title, position: r.position });
        updated++;
      } else {
        await ctx.db.insert("lessons", { trackId, ...r, active: true, createdAt: Date.now() });
        inserted++;
      }
    }
    return { inserted, updated };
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
