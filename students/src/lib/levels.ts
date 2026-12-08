import type { Cefr } from "../../convex/lib/cambridgeResults";

// Badge colours per CEFR level — a warm-to-cool ramp from beginner to
// advanced, each dark enough for white text.
export const CEFR_COLOURS: Record<Cefr, string> = {
  preA1: "#b5473a",
  A1: "#c26a1d",
  A2: "#9a7d0a",
  B1: "#3d8a3d",
  B2: "#1f7a7a",
  C1: "#2d318b",
  C2: "#5b2d8b",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"];

// "2026-09-12" → "12 Sept 2026"
export function formatLevelDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
