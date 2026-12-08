import { CEFR_DISPLAY, type Cefr } from "../../convex/lib/cambridgeResults";
import { CEFR_COLOURS } from "../lib/levels";

export default function LevelBadge({ cefr, unverified }: { cefr: Cefr; unverified?: boolean }) {
  return (
    <span className="level-badge" style={{ background: CEFR_COLOURS[cefr] }}>
      {CEFR_DISPLAY[cefr]}
      {unverified && <span className="level-badge-dot" title="Self-reported, not yet verified" />}
    </span>
  );
}
