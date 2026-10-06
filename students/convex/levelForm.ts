// Public (no login) functions behind the /level form. BUILD_SPEC_LEVELS.md §4.
//
// Every function is code-gated server-side on every call — never trust that
// the client passed Screen A. They're all mutations (even the read-only
// ones) because the rate limiter can only consume tokens inside a mutation,
// and without that, the class code could be brute-forced by script.
//
// A wrong code RETURNS a generic result instead of throwing: Convex rolls
// back a mutation's writes when it throws, which would also roll back the
// rate limiter's count of the failed guess.
//
// Safeguarding: nothing here may return any person field beyond what the
// spec lists (personId + display name; cefr + testDate). No camp, age,
// notes, photo, etc.

import { v } from "convex/values";
import { RateLimiter, MINUTE, HOUR } from "@convex-dev/rate-limiter";
import { mutation, type MutationCtx } from "./_generated/server";
import { components } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { normalizeForMatch } from "./lib/matching";
import { findCambridgeResult, sourceTestValidator } from "./lib/cambridgeResults";
import { getLevelFormCode, normalizeCode, recomputeCurrentLevel, todayIso, latestRecord } from "./lib/levels";

// Global (not per-device) limits — the class code is the main gate; these
// just stop a script hammering it. Generous enough for a full Zoom class
// typing at once. Wrong codes are capped per minute AND per hour, so a
// script can't grind through a word list at the per-minute refill rate.
const rateLimiter = new RateLimiter(components.rateLimiter, {
  levelFormWrongCode: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 20 },
  levelFormWrongCodeHourly: { kind: "token bucket", rate: 100, period: HOUR, capacity: 100 },
  levelFormSearch: { kind: "token bucket", rate: 300, period: MINUTE, capacity: 300 },
  levelFormSubmit: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 30 },
});

type Gate = { ok: true } | { ok: false; reason: "bad_code" | "busy" };

async function checkGate(ctx: MutationCtx, code: string): Promise<Gate> {
  // While the wrong-code bucket is empty, refuse every attempt (right or
  // wrong) — otherwise a script could keep guessing during the lockout.
  const minute = await rateLimiter.check(ctx, "levelFormWrongCode");
  const hour = await rateLimiter.check(ctx, "levelFormWrongCodeHourly");
  if (!minute.ok || !hour.ok) return { ok: false, reason: "busy" };

  const expected = await getLevelFormCode(ctx);
  const given = normalizeCode(code);
  if (!expected || !given || given !== normalizeCode(expected)) {
    await rateLimiter.limit(ctx, "levelFormWrongCode");
    await rateLimiter.limit(ctx, "levelFormWrongCodeHourly");
    return { ok: false, reason: "bad_code" };
  }
  return { ok: true };
}

function isSearchableStudent(person: Doc<"people"> | null): person is Doc<"people"> {
  return !!person && person.role === "student" && person.approvalStatus === "approved";
}

function normalizeName(s: string): string {
  const stripped = s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  return normalizeForMatch(stripped).normalized;
}

function displayName(person: Doc<"people">): string {
  return person.nickname ? `${person.name} (${person.nickname})` : person.name;
}

export const checkCode = mutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const gate = await checkGate(ctx, code);
    return gate.ok ? { ok: true as const } : { ok: false as const, reason: gate.reason };
  },
});

export const searchNames = mutation({
  args: { code: v.string(), query: v.string() },
  handler: async (ctx, { code, query }) => {
    const gate = await checkGate(ctx, code);
    if (!gate.ok) return { status: gate.reason };

    const q = normalizeName(query);
    if (q.length < 2) return { status: "ok" as const, results: [] };

    const search = await rateLimiter.limit(ctx, "levelFormSearch");
    if (!search.ok) return { status: "busy" as const };

    const students = (
      await ctx.db
        .query("people")
        .withIndex("by_role", (r) => r.eq("role", "student"))
        .collect()
    ).filter(isSearchableStudent);

    // Tier 0: a word (or the whole string) starts with the query.
    // Tier 1: the query appears anywhere. Best tier across name/nickname/aliases.
    const ranked: { person: Doc<"people">; tier: number }[] = [];
    for (const person of students) {
      let best = Infinity;
      for (const candidate of [person.name, person.nickname, ...person.aliases]) {
        if (!candidate) continue;
        const c = normalizeName(candidate);
        if (c.startsWith(q) || c.split(" ").some((w) => w.startsWith(q))) {
          best = 0;
          break;
        }
        if (c.includes(q)) best = Math.min(best, 1);
      }
      if (best !== Infinity) ranked.push({ person, tier: best });
    }
    ranked.sort((a, b) => a.tier - b.tier || a.person.name.localeCompare(b.person.name));

    return {
      status: "ok" as const,
      results: ranked.slice(0, 5).map(({ person }) => ({
        personId: person._id,
        displayName: displayName(person),
      })),
    };
  },
});

export const getExistingLevel = mutation({
  args: { code: v.string(), personId: v.id("people") },
  handler: async (ctx, { code, personId }) => {
    const gate = await checkGate(ctx, code);
    if (!gate.ok) return { status: gate.reason };

    const person = await ctx.db.get(personId);
    if (!isSearchableStudent(person)) return { status: "not_found" as const };
    if (!person.currentLevel) return { status: "ok" as const, level: null };

    const latest = latestRecord(
      await ctx.db
        .query("levelRecords")
        .withIndex("by_person", (q) => q.eq("personId", personId))
        .collect()
    );
    return {
      status: "ok" as const,
      level: { cefr: person.currentLevel, testDate: latest?.testDate ?? null },
    };
  },
});

export const submitLevel = mutation({
  args: {
    code: v.string(),
    personId: v.id("people"),
    sourceTest: sourceTestValidator,
    resultLabel: v.string(),
    confirmOverwrite: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const gate = await checkGate(ctx, args.code);
    if (!gate.ok) return { status: gate.reason };

    // CEFR is derived here from the badge — never accepted from the client.
    const result = findCambridgeResult(args.sourceTest, args.resultLabel);
    if (!result) return { status: "invalid" as const };

    const person = await ctx.db.get(args.personId);
    if (!isSearchableStudent(person)) return { status: "not_found" as const };

    // Guarantees the "Is this you?" step even if the UI is bypassed.
    if (person.currentLevel && args.confirmOverwrite !== true) {
      return { status: "needs_confirmation" as const };
    }

    const submit = await rateLimiter.limit(ctx, "levelFormSubmit");
    if (!submit.ok) return { status: "busy" as const };

    await ctx.db.insert("levelRecords", {
      personId: person._id,
      cefr: result.cefr,
      sourceTest: result.sourceTest,
      resultLabel: result.label,
      testDate: todayIso(),
      entrySource: "self_form",
      recordedBy: "self",
      verified: false,
      supersededPreviousLevel: person.currentLevel,
      createdAt: Date.now(),
    });
    await recomputeCurrentLevel(ctx, person._id);

    return { status: "saved" as const, firstName: person.name.trim().split(/\s+/)[0] };
  },
});

export const submitRequest = mutation({
  args: {
    code: v.string(),
    typedName: v.string(),
    sourceTest: sourceTestValidator,
    resultLabel: v.string(),
  },
  handler: async (ctx, args) => {
    const gate = await checkGate(ctx, args.code);
    if (!gate.ok) return { status: gate.reason };

    const typedName = args.typedName.trim().replace(/\s+/g, " ");
    if (typedName.length < 2 || typedName.length > 100) return { status: "invalid" as const };

    const result = findCambridgeResult(args.sourceTest, args.resultLabel);
    if (!result) return { status: "invalid" as const };

    const submit = await rateLimiter.limit(ctx, "levelFormSubmit");
    if (!submit.ok) return { status: "busy" as const };

    await ctx.db.insert("levelRequests", {
      typedName,
      cefr: result.cefr,
      sourceTest: result.sourceTest,
      resultLabel: result.label,
      status: "pending",
      createdAt: Date.now(),
    });
    return { status: "saved" as const };
  },
});
