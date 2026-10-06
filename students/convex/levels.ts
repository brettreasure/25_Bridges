// Admin-only functions for the English level feature. BUILD_SPEC_LEVELS.md §4–5.

import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./adminGuard";
import { CEFR_LEVELS, cefrValidator, sourceTestValidator } from "./lib/cambridgeResults";
import {
  LEVEL_FORM_CODE_KEY,
  getLevelFormCode,
  latestRecord,
  normalizeCode,
  recomputeCurrentLevel,
} from "./lib/levels";

// ---------------------------------------------------------------------
// Class code
// ---------------------------------------------------------------------

export const getFormCode = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await getLevelFormCode(ctx);
  },
});

export const setFormCode = mutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const admin = await requireAdmin(ctx);
    const value = code.trim();
    if (value.length < 3 || value.length > 30) {
      throw new ConvexError("The class code must be 3 to 30 characters.");
    }
    if (normalizeCode(value) !== value.toLowerCase()) {
      throw new ConvexError("The class code can't start or end with a space.");
    }
    const existing = await ctx.db
      .query("appSettings")
      .withIndex("by_key", (q) => q.eq("key", LEVEL_FORM_CODE_KEY))
      .first();
    const patch = { value, updatedBy: admin.email, updatedAt: Date.now() };
    if (existing) {
      await ctx.db.patch(existing._id, patch);
    } else {
      await ctx.db.insert("appSettings", { key: LEVEL_FORM_CODE_KEY, ...patch });
    }
  },
});

// ---------------------------------------------------------------------
// Level records
// ---------------------------------------------------------------------

export const listForPerson = query({
  args: { personId: v.id("people") },
  handler: async (ctx, { personId }) => {
    await requireAdmin(ctx);
    const records = await ctx.db
      .query("levelRecords")
      .withIndex("by_person", (q) => q.eq("personId", personId))
      .collect();
    return records.sort((a, b) => b.testDate.localeCompare(a.testDate) || b.createdAt - a.createdAt);
  },
});

// For the People directory's Level column — the latest record per person
// (so the "unverified" dot can be shown), in one query.
export const latestForAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const all = await ctx.db.query("levelRecords").collect();
    const byPerson = new Map<string, Doc<"levelRecords">[]>();
    for (const r of all) {
      const list = byPerson.get(r.personId) ?? [];
      list.push(r);
      byPerson.set(r.personId, list);
    }
    const out: Record<string, { cefr: Doc<"levelRecords">["cefr"]; verified: boolean; testDate: string }> = {};
    for (const [personId, records] of byPerson) {
      const latest = latestRecord(records)!;
      out[personId] = { cefr: latest.cefr, verified: latest.verified, testDate: latest.testDate };
    }
    return out;
  },
});

async function insertRecord(
  ctx: MutationCtx,
  personId: Id<"people">,
  fields: Omit<Doc<"levelRecords">, "_id" | "_creationTime" | "personId" | "supersededPreviousLevel" | "createdAt">
) {
  const person = await ctx.db.get(personId);
  if (!person) throw new ConvexError("Person not found.");
  await ctx.db.insert("levelRecords", {
    personId,
    ...fields,
    supersededPreviousLevel: person.currentLevel,
    createdAt: Date.now(),
  });
  await recomputeCurrentLevel(ctx, personId);
}

// Teacher entry — verified from the start.
export const addRecord = mutation({
  args: {
    personId: v.id("people"),
    cefr: cefrValidator,
    sourceTest: sourceTestValidator,
    resultLabel: v.optional(v.string()),
    testDate: v.string(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.testDate)) throw new ConvexError("Test date is required.");
    await insertRecord(ctx, args.personId, {
      cefr: args.cefr,
      sourceTest: args.sourceTest,
      resultLabel: args.resultLabel?.trim() || undefined,
      testDate: args.testDate,
      entrySource: "admin",
      recordedBy: admin.email,
      verified: true,
      verifiedBy: admin.email,
      verifiedAt: Date.now(),
      notes: args.notes?.trim() || undefined,
    });
  },
});

export const verifyRecord = mutation({
  args: { recordId: v.id("levelRecords") },
  handler: async (ctx, { recordId }) => {
    const admin = await requireAdmin(ctx);
    const record = await ctx.db.get(recordId);
    if (!record) throw new ConvexError("Record not found.");
    await ctx.db.patch(recordId, { verified: true, verifiedBy: admin.email, verifiedAt: Date.now() });
  },
});

// Also the "revert" for a wrong self-entry: currentLevel falls back to the
// previous remaining record (or empty).
export const deleteRecord = mutation({
  args: { recordId: v.id("levelRecords") },
  handler: async (ctx, { recordId }) => {
    await requireAdmin(ctx);
    const record = await ctx.db.get(recordId);
    if (!record) throw new ConvexError("Record not found.");
    await ctx.db.delete(recordId);
    await recomputeCurrentLevel(ctx, record.personId);
  },
});

export const unverifiedRecords = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const records = await ctx.db
      .query("levelRecords")
      .withIndex("by_verified", (q) => q.eq("verified", false))
      .collect();
    records.sort((a, b) => b.createdAt - a.createdAt);
    return await Promise.all(
      records.slice(0, 100).map(async (r) => {
        const person = await ctx.db.get(r.personId);
        return { ...r, personName: person?.name ?? "(deleted)" };
      })
    );
  },
});

// ---------------------------------------------------------------------
// "I can't find my name" queue
// ---------------------------------------------------------------------

export const pendingRequests = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const requests = await ctx.db
      .query("levelRequests")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();
    return requests.sort((a, b) => a.createdAt - b.createdAt);
  },
});

export const getRequest = query({
  args: { requestId: v.id("levelRequests") },
  handler: async (ctx, { requestId }) => {
    await requireAdmin(ctx);
    return await ctx.db.get(requestId);
  },
});

export const pendingRequestCount = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const requests = await ctx.db
      .query("levelRequests")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();
    return requests.length;
  },
});

// link: attach the level to an existing person and learn the typed name
//   as an alias so they're found next time.
// create: same, for a person the admin just created from the pre-filled
//   add-person form (src/admin/AddPerson.tsx).
// ignore: kept for audit.
export const resolveRequest = mutation({
  args: {
    requestId: v.id("levelRequests"),
    action: v.union(v.literal("link"), v.literal("create"), v.literal("ignore")),
    personId: v.optional(v.id("people")),
  },
  handler: async (ctx, { requestId, action, personId }) => {
    const admin = await requireAdmin(ctx);
    const request = await ctx.db.get(requestId);
    if (!request) throw new ConvexError("Request not found.");
    if (request.status !== "pending") throw new ConvexError("This request has already been resolved.");

    if (action !== "ignore") {
      if (!personId) throw new ConvexError("Choose a person first.");
      const person = await ctx.db.get(personId);
      if (!person) throw new ConvexError("Person not found.");

      await insertRecord(ctx, personId, {
        cefr: request.cefr,
        sourceTest: request.sourceTest,
        resultLabel: request.resultLabel,
        testDate: new Date(request.createdAt).toISOString().slice(0, 10),
        entrySource: "self_form",
        recordedBy: "self",
        verified: false,
      });

      const known = [person.name, person.nickname, ...person.aliases]
        .filter((n): n is string => !!n)
        .map((n) => n.toLowerCase());
      if (!known.includes(request.typedName.toLowerCase())) {
        await ctx.db.patch(personId, { aliases: [...person.aliases, request.typedName], updatedAt: Date.now() });
      }
    }

    await ctx.db.patch(requestId, {
      status: action === "link" ? "linked" : action === "create" ? "created" : "ignored",
      resolvedPersonId: action === "ignore" ? undefined : personId,
      resolvedBy: admin.email,
      resolvedAt: Date.now(),
    });
  },
});

// ---------------------------------------------------------------------
// Summary & class lists (approved students only)
// ---------------------------------------------------------------------

export const counts = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const students = (
      await ctx.db
        .query("people")
        .withIndex("by_role", (q) => q.eq("role", "student"))
        .collect()
    ).filter((p) => p.approvalStatus === "approved");
    const out: Record<string, number> = Object.fromEntries([...CEFR_LEVELS, "none"].map((l) => [l, 0]));
    for (const p of students) out[p.currentLevel ?? "none"]++;
    return out;
  },
});

// One row per student at the chosen levels ("none" = no level yet). Used
// for the class-list print view and CSV — never includes `notes`.
export const classList = query({
  args: { levels: v.array(v.union(cefrValidator, v.literal("none"))) },
  handler: async (ctx, { levels }) => {
    await requireAdmin(ctx);
    const wanted = new Set<string>(levels);
    const students = (
      await ctx.db
        .query("people")
        .withIndex("by_role", (q) => q.eq("role", "student"))
        .collect()
    ).filter((p) => p.approvalStatus === "approved" && wanted.has(p.currentLevel ?? "none"));

    const rows = await Promise.all(
      students.map(async (p) => {
        const latest = latestRecord(
          await ctx.db
            .query("levelRecords")
            .withIndex("by_person", (q) => q.eq("personId", p._id))
            .collect()
        );
        return {
          personId: p._id,
          name: p.name,
          nickname: p.nickname ?? "",
          currentLevel: p.currentLevel ?? null,
          levelDate: latest?.testDate ?? "",
          resultLabel: latest?.resultLabel ?? "",
          sourceTest: latest?.sourceTest ?? "",
          verified: latest ? latest.verified : null,
          camp: p.camp ?? "",
          town: p.location?.town ?? "",
        };
      })
    );
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  },
});
