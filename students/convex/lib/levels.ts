// Shared helpers for the English level feature (BUILD_SPEC_LEVELS.md).

import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export const LEVEL_FORM_CODE_KEY = "levelFormCode";

export function normalizeCode(code: string): string {
  return code.trim().toLowerCase();
}

export async function getLevelFormCode(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  const setting = await ctx.db
    .query("appSettings")
    .withIndex("by_key", (q) => q.eq("key", LEVEL_FORM_CODE_KEY))
    .first();
  return setting?.value ?? null;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

// "Most recent" = latest testDate, ties broken by when it was entered.
export function latestRecord(records: Doc<"levelRecords">[]): Doc<"levelRecords"> | null {
  let latest: Doc<"levelRecords"> | null = null;
  for (const r of records) {
    if (
      !latest ||
      r.testDate > latest.testDate ||
      (r.testDate === latest.testDate && r.createdAt > latest.createdAt)
    ) {
      latest = r;
    }
  }
  return latest;
}

// Keeps people.currentLevel equal to the cefr of the person's most recent
// levelRecords row. Call inside every mutation that adds or deletes one.
export async function recomputeCurrentLevel(ctx: MutationCtx, personId: Id<"people">) {
  const records = await ctx.db
    .query("levelRecords")
    .withIndex("by_person", (q) => q.eq("personId", personId))
    .collect();
  const latest = latestRecord(records);
  const person = await ctx.db.get(personId);
  if (!person) return;
  await ctx.db.patch(personId, {
    currentLevel: latest?.cefr,
    currentLevelUpdatedAt: latest ? Date.now() : undefined,
    updatedAt: Date.now(),
  });
}
