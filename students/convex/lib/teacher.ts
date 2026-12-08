// Teacher identity for /lessons (BUILD_SPEC_LESSONS.md §4, §9).
//
// The live app has no separate teacher login: a teacher is a `people` row
// with role "teacher" that signs in through the household portal (the
// /portal/claim flow accepts any role — see convex/portal.ts). So the
// signed-in session's email → approved, claimed `people` row(s) with role
// "teacher". Active admins may use /lessons too; for them the claim step is
// skipped (they already sign in), but they still need a teacher row with
// their email, because every log belongs to a `people` teacher.
//
// The teacher always comes from the session — never from a client argument.

import { ConvexError } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";

export type TeacherAccess =
  | { status: "signed_out" }
  | { status: "not_teacher"; isAdmin: boolean }
  | { status: "teacher"; teacher: Doc<"people">; isAdmin: boolean };

export async function getTeacherAccess(ctx: QueryCtx | MutationCtx): Promise<TeacherAccess> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return { status: "signed_out" };
  const user = await ctx.db.get(userId);
  const email = (user as { email?: string } | null)?.email?.toLowerCase();
  if (!email) return { status: "signed_out" };

  const admin = await ctx.db
    .query("adminUsers")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();
  const isAdmin = !!admin && admin.isActive;

  // NOT 1:1 — a household email can cover several people. .collect().
  const linked = await ctx.db
    .query("people")
    .withIndex("by_email", (q) => q.eq("email", email))
    .collect();
  const teachers = linked
    .filter(
      (p) => p.role === "teacher" && p.approvalStatus === "approved" && (isAdmin || p.claimedAt !== undefined)
    )
    // Deterministic if an email ever covers two teacher rows: oldest first.
    .sort((a, b) => a._creationTime - b._creationTime);

  if (teachers.length === 0) return { status: "not_teacher", isAdmin };
  return { status: "teacher", teacher: teachers[0], isAdmin };
}

export async function requireTeacher(ctx: QueryCtx | MutationCtx): Promise<Doc<"people">> {
  const access = await getTeacherAccess(ctx);
  if (access.status === "signed_out") throw new ConvexError("Not signed in.");
  if (access.status !== "teacher") throw new ConvexError("Only teachers can use the lesson queue.");
  return access.teacher;
}
