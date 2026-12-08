// Teacher lesson queue (/lessons). BUILD_SPEC_LESSONS.md §4, §9.
// Every function takes the teacher from the session (convex/lib/teacher.ts),
// never from an argument.

import { v, ConvexError } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { cefrForEngooLevel } from "./lib/engooLevels";
import { PRIMARY_COURSE, perthToday } from "./lib/lessons";
import { getTeacherAccess, requireTeacher } from "./lib/teacher";

const ARCHIVE_PAGE = 200;

async function activeClassTracks(ctx: QueryCtx) {
  return (await ctx.db.query("lessonTracks").withIndex("by_pool", (q) => q.eq("pool", "class")).collect()).filter(
    (t) => t.active
  );
}

async function activeLessons(ctx: QueryCtx, trackId: Id<"lessonTracks">) {
  return (
    await ctx.db
      .query("lessons")
      .withIndex("by_track_position", (q) => q.eq("trackId", trackId))
      .collect()
  ).filter((l) => l.active);
}

async function taughtLessonIds(ctx: QueryCtx, teacherId: Id<"people">, trackId: Id<"lessonTracks">) {
  const logs = await ctx.db
    .query("lessonLogs")
    .withIndex("by_teacher_track", (q) => q.eq("teacherId", teacherId).eq("trackId", trackId))
    .collect();
  return new Set<string>(logs.map((l) => l.lessonId));
}

function lessonCard(l: Doc<"lessons">) {
  return { _id: l._id, title: l.title, engooUrl: l.engooUrl, position: l.position };
}

// Non-throwing: lets /lessons show a friendly message instead of crashing
// (this app has no error boundary).
export const me = query({
  args: {},
  handler: async (ctx) => {
    const access = await getTeacherAccess(ctx);
    if (access.status === "teacher") {
      return { status: "teacher" as const, name: access.teacher.name, isAdmin: access.isAdmin };
    }
    return access.status === "signed_out"
      ? { status: "signed_out" as const }
      : { status: "not_teacher" as const, isAdmin: access.isAdmin };
  },
});

export const listCourses = query({
  args: {},
  handler: async (ctx) => {
    await requireTeacher(ctx);
    const byCourse = new Map<string, { courseName: string; trackCount: number; minLevel: number }>();
    for (const t of await activeClassTracks(ctx)) {
      const c = byCourse.get(t.courseName) ?? { courseName: t.courseName, trackCount: 0, minLevel: t.engooLevel };
      c.trackCount++;
      c.minLevel = Math.min(c.minLevel, t.engooLevel);
      byCourse.set(t.courseName, c);
    }
    return [...byCourse.values()]
      .sort(
        (a, b) =>
          Number(b.courseName === PRIMARY_COURSE) - Number(a.courseName === PRIMARY_COURSE) ||
          a.minLevel - b.minLevel ||
          a.courseName.localeCompare(b.courseName)
      )
      .map(({ courseName, trackCount }) => ({ courseName, trackCount }));
  },
});

export const listTracks = query({
  args: { courseName: v.string() },
  handler: async (ctx, { courseName }) => {
    const teacher = await requireTeacher(ctx);
    const tracks = (await activeClassTracks(ctx))
      .filter((t) => t.courseName === courseName)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.engooLevel - b.engooLevel || a.name.localeCompare(b.name));
    const out = [];
    for (const t of tracks) {
      const lessons = await activeLessons(ctx, t._id);
      const taught = await taughtLessonIds(ctx, teacher._id, t._id);
      out.push({
        _id: t._id,
        name: t.name,
        engooLevel: t.engooLevel,
        cefr: cefrForEngooLevel(t.engooLevel),
        sequenced: t.sequenced,
        totalCount: lessons.length,
        taughtCount: lessons.filter((l) => taught.has(l._id)).length,
      });
    }
    return out;
  },
});

export const getQueue = query({
  args: { trackId: v.id("lessonTracks") },
  handler: async (ctx, { trackId }) => {
    const teacher = await requireTeacher(ctx);
    const track = await ctx.db.get(trackId);
    // Vault tracks never appear in the teacher queue.
    if (!track || !track.active || track.pool !== "class") return null;
    const lessons = await activeLessons(ctx, trackId);
    const taught = await taughtLessonIds(ctx, teacher._id, trackId);
    const untaught = lessons.filter((l) => !taught.has(l._id)).sort((a, b) => a.position - b.position);
    const cefr = cefrForEngooLevel(track.engooLevel);

    // When the track is finished, suggest other class tracks at this CEFR level.
    const sameLevel =
      untaught.length === 0
        ? (await activeClassTracks(ctx))
            .filter((t) => t._id !== trackId && cefrForEngooLevel(t.engooLevel) === cefr)
            .map((t) => ({ _id: t._id, name: t.name, courseName: t.courseName }))
        : [];

    return {
      trackName: track.name,
      courseName: track.courseName,
      cefr,
      engooLevel: track.engooLevel,
      sequenced: track.sequenced,
      totalCount: lessons.length,
      remaining: untaught.length,
      next: track.sequenced && untaught[0] ? lessonCard(untaught[0]) : null,
      upcoming: track.sequenced ? untaught.slice(1, 4).map(lessonCard) : [],
      lessons: track.sequenced ? [] : untaught.map(lessonCard),
      sameLevel,
    };
  },
});

// Idempotent per teacher + lesson + Perth day.
export const teach = mutation({
  args: { lessonId: v.id("lessons") },
  handler: async (ctx, { lessonId }) => {
    const teacher = await requireTeacher(ctx);
    const lesson = await ctx.db.get(lessonId);
    if (!lesson || !lesson.active) throw new ConvexError("That lesson isn't available.");
    const track = await ctx.db.get(lesson.trackId);
    if (!track || !track.active || track.pool !== "class") throw new ConvexError("That lesson isn't in the teaching queue.");

    const taughtOn = perthToday();
    const existing = (
      await ctx.db
        .query("lessonLogs")
        .withIndex("by_teacher_date", (q) => q.eq("teacherId", teacher._id).eq("taughtOn", taughtOn))
        .collect()
    ).find((l) => l.lessonId === lessonId);
    if (existing) return { logId: existing._id };

    const logId = await ctx.db.insert("lessonLogs", {
      teacherId: teacher._id,
      lessonId,
      trackId: lesson.trackId,
      taughtOn,
      createdAt: Date.now(),
    });
    return { logId };
  },
});

// Teachers can undo only their own logs, and only today's (Perth).
export const undo = mutation({
  args: { logId: v.id("lessonLogs") },
  handler: async (ctx, { logId }) => {
    const teacher = await requireTeacher(ctx);
    const log = await ctx.db.get(logId);
    if (!log) return; // already undone
    if (log.teacherId !== teacher._id) throw new ConvexError("That isn't your log.");
    if (log.taughtOn !== perthToday()) throw new ConvexError("Only today's lessons can be undone.");
    await ctx.db.delete(logId);
  },
});

export const archive = query({
  args: {
    courseName: v.optional(v.string()),
    trackId: v.optional(v.id("lessonTracks")),
    limit: v.optional(v.number()), // "Load more" adds ARCHIVE_PAGE each time
  },
  handler: async (ctx, { courseName, trackId, limit }) => {
    const teacher = await requireTeacher(ctx);
    const logs = await ctx.db
      .query("lessonLogs")
      .withIndex("by_teacher_date", (q) => q.eq("teacherId", teacher._id))
      .order("desc")
      .collect();
    const today = perthToday();
    const tracks = new Map<string, Doc<"lessonTracks"> | null>();
    const filterTracks = new Map<string, { _id: Id<"lessonTracks">; name: string; courseName: string }>();
    const rows = [];
    for (const log of logs) {
      if (!tracks.has(log.trackId)) tracks.set(log.trackId, await ctx.db.get(log.trackId));
      const track = tracks.get(log.trackId);
      if (track) filterTracks.set(track._id, { _id: track._id, name: track.name, courseName: track.courseName });
      if (trackId && log.trackId !== trackId) continue;
      if (courseName && track?.courseName !== courseName) continue;
      rows.push({ log, track });
    }
    const cap = limit ?? ARCHIVE_PAGE;
    const page = [];
    for (const { log, track } of rows.slice(0, cap)) {
      const lesson = await ctx.db.get(log.lessonId);
      page.push({
        _id: log._id,
        taughtOn: log.taughtOn,
        courseName: track?.courseName ?? "",
        trackName: track?.name ?? "(deleted track)",
        cefr: track ? cefrForEngooLevel(track.engooLevel) : null,
        title: lesson?.title ?? "(deleted lesson)",
        engooUrl: lesson?.engooUrl ?? null,
        canUndo: log.taughtOn === today,
      });
    }
    return {
      rows: page,
      hasMore: rows.length > cap,
      pageSize: ARCHIVE_PAGE,
      tracks: [...filterTracks.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});
