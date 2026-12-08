// Public Study vault (/study). BUILD_SPEC_LESSONS.md §5, §9.
// No auth, no IDs, no teacher or student data — just titles and Engoo links
// for active vault tracks, grouped by derived CEFR level.

import { query } from "./_generated/server";
import { cefrForEngooLevel } from "./lib/engooLevels";

export const listVault = query({
  args: {},
  handler: async (ctx) => {
    const tracks = (await ctx.db.query("lessonTracks").withIndex("by_pool", (q) => q.eq("pool", "vault")).collect())
      .filter((t) => t.active)
      .sort(
        (a, b) => a.engooLevel - b.engooLevel || a.courseName.localeCompare(b.courseName) || a.sortOrder - b.sortOrder
      );
    const out = [];
    for (const t of tracks) {
      const lessons = (
        await ctx.db
          .query("lessons")
          .withIndex("by_track_position", (q) => q.eq("trackId", t._id))
          .collect()
      )
        .filter((l) => l.active)
        .map((l) => ({ title: l.title, engooUrl: l.engooUrl }));
      if (lessons.length === 0) continue;
      out.push({ cefr: cefrForEngooLevel(t.engooLevel), trackName: t.name, lessons });
    }
    return out;
  },
});
