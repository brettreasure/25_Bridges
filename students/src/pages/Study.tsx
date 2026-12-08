// /study — public Study vault. BUILD_SPEC_LESSONS.md §5.
//
// No login, no class code, and NO tracking: lessons are plain links, nothing
// is logged or stored (not even the selected tab). The ✓ on opened lessons
// comes purely from the browser's own :visited state (see Study.css).

import { useState } from "react";
import { useQuery } from "convex/react";
import "@fontsource/noto-sans-myanmar/400.css";
import { api } from "../../convex/_generated/api";
import { CEFR_DISPLAY, type Cefr } from "../../convex/lib/cambridgeResults";
import { BilingualBlock, BilingualInline } from "../components/Bilingual";
import { CEFR_COLOURS } from "../lib/levels";
import { studyLabels as L } from "../studyLabels";
import "./Study.css";

// C2 students use C1 (no Engoo level reaches C2).
const TABS: Cefr[] = ["preA1", "A1", "A2", "B1", "B2", "C1"];

export default function Study() {
  const vault = useQuery(api.study.listVault, {});
  const [level, setLevel] = useState<Cefr>("A1");
  const tracks = vault?.filter((t) => t.cefr === level) ?? [];

  return (
    <div className="study-page">
      <BilingualBlock as="div" className="study-title" text={L.studyTitle} />
      <BilingualBlock className="study-intro" text={L.studyIntro} />

      <div className="study-tabs" role="tablist">
        {TABS.map((cefr) => (
          <button
            key={cefr}
            type="button"
            role="tab"
            aria-selected={cefr === level}
            className="study-tab"
            style={{ background: CEFR_COLOURS[cefr] }}
            onClick={() => setLevel(cefr)}
          >
            {CEFR_DISPLAY[cefr]}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {vault === undefined ? (
          <p className="study-message">…</p>
        ) : tracks.length === 0 ? (
          <BilingualBlock className="study-message" text={level === "preA1" ? L.studyPreA1 : L.studyEmpty} />
        ) : (
          <>
            <BilingualBlock className="study-hint" text={L.studyVisitedHint} />
            {tracks.map((t) => (
              <section key={t.trackName} className="study-track">
                <h2>{t.trackName}</h2>
                <ul>
                  {t.lessons.map((l) => (
                    <li key={l.engooUrl}>
                      <a className="study-lesson" href={l.engooUrl} target="_blank" rel="noopener">
                        <svg className="study-check" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                          <path d="M7.6 14.2 3.9 10.5l1.4-1.4 2.3 2.3 6.9-6.9 1.4 1.4z" />
                        </svg>
                        <span className="study-lesson-title">{l.title}</span>
                        <span className="study-open">
                          <BilingualInline text={L.openLesson} /> ›
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
