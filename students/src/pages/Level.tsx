import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import "@fontsource/noto-sans-myanmar/400.css";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CAMBRIDGE_RESULTS, CEFR_DISPLAY, type Cefr } from "../../convex/lib/cambridgeResults";
import { BilingualBlock, BilingualInline } from "../components/Bilingual";
import { levelLabels as L } from "../levelLabels";
import { CEFR_COLOURS, formatLevelDate } from "../lib/levels";
import "./Level.css";

// Public, no-login form for recording a Cambridge "Test your English"
// result. BUILD_SPEC_LEVELS.md §2. Used on shared devices, so:
// - only the class code is ever persisted (sessionStorage, not localStorage)
// - every save, "No, that's not me", and 60 s of idleness wipes all
//   student state back to a blank name search
// - the selected person lives in component state, never the URL

const CODE_KEY = "levelFormCode";
const IDLE_MS = 60_000;
const THANKS_MS = 3_000;

function readStoredCode(): string {
  try {
    return sessionStorage.getItem(CODE_KEY) ?? "";
  } catch {
    return "";
  }
}

function storeCode(code: string | null) {
  try {
    if (code) sessionStorage.setItem(CODE_KEY, code);
    else sessionStorage.removeItem(CODE_KEY);
  } catch {
    // Private mode etc. — the student just re-enters the code next time.
  }
}

type Screen = "code" | "find" | "cantFind" | "confirm" | "result" | "dontKnow" | "thanks";

interface Selected {
  personId: Id<"people">;
  displayName: string;
}

export default function Level() {
  const checkCode = useMutation(api.levelForm.checkCode);
  const searchNames = useMutation(api.levelForm.searchNames);
  const getExistingLevel = useMutation(api.levelForm.getExistingLevel);
  const submitLevel = useMutation(api.levelForm.submitLevel);
  const submitRequest = useMutation(api.levelForm.submitRequest);

  const [code, setCode] = useState(readStoredCode);
  const [screen, setScreen] = useState<Screen>(() => (readStoredCode() ? "find" : "code"));

  // Per-student state — everything below is wiped by resetStudent().
  const [codeInput, setCodeInput] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Selected[] | null>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [existing, setExisting] = useState<{ cefr: Cefr; testDate: string | null } | null>(null);
  const [typedName, setTypedName] = useState("");
  const [resultIndex, setResultIndex] = useState<number | null>(null);
  const [thanksName, setThanksName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchSeq = useRef(0);

  const resetStudent = useCallback(() => {
    searchSeq.current++;
    setQuery("");
    setResults(null);
    setSelected(null);
    setExisting(null);
    setTypedName("");
    setResultIndex(null);
    setThanksName(null);
    setBusy(false);
    setError(null);
    setScreen("find");
  }, []);

  const backToCode = useCallback(() => {
    resetStudent();
    storeCode(null);
    setCode("");
    setCodeInput("");
    setScreen("code");
  }, [resetStudent]);

  // Shared handling for the generic gate failures every public call can return.
  function handleGate(status: string): boolean {
    if (status === "bad_code") {
      backToCode();
      return true;
    }
    if (status === "busy" || status === "invalid" || status === "not_found") {
      setError(L.errorTryAgain.en);
      setBusy(false);
      return true;
    }
    return false;
  }

  // Idle timeout: any screen after A, untouched for 60 s → blank Screen B.
  useEffect(() => {
    if (screen === "code") return;
    let timer = setTimeout(resetStudent, IDLE_MS);
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(resetStudent, IDLE_MS);
    };
    const events = ["pointerdown", "keydown", "input", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, bump));
    };
  }, [screen, resetStudent]);

  // Thank-you screen auto-resets after 3 s.
  useEffect(() => {
    if (screen !== "thanks") return;
    const timer = setTimeout(resetStudent, THANKS_MS);
    return () => clearTimeout(timer);
  }, [screen, resetStudent]);

  // Debounced type-ahead search (2+ characters, ~300 ms).
  useEffect(() => {
    if (screen !== "find") return;
    const trimmed = query.trim();
    const seq = ++searchSeq.current;
    if (trimmed.length < 2) {
      setResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await searchNames({ code, query: trimmed });
        if (seq !== searchSeq.current) return; // a newer search superseded this one
        if (handleGate(res.status)) return;
        if (res.status === "ok") {
          setError(null);
          setResults(res.results);
        }
      } catch {
        if (seq === searchSeq.current) setError(L.errorTryAgain.en);
      }
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- searchNames/handleGate are stable for this purpose; re-running on them would re-fire searches
  }, [query, screen, code]);

  async function handleCode(e: FormEvent) {
    e.preventDefault();
    const entered = codeInput.trim();
    if (!entered) return;
    setBusy(true);
    setError(null);
    try {
      const res = await checkCode({ code: entered });
      if (res.ok) {
        storeCode(entered);
        setCode(entered);
        resetStudent();
      } else {
        setError(res.reason === "bad_code" ? L.classCodeWrong.en : L.errorTryAgain.en);
      }
    } catch {
      setError(L.errorTryAgain.en);
    } finally {
      setBusy(false);
    }
  }

  async function choosePerson(person: Selected) {
    setBusy(true);
    setError(null);
    try {
      const res = await getExistingLevel({ code, personId: person.personId });
      if (handleGate(res.status)) return;
      if (res.status !== "ok") return;
      setSelected(person);
      searchSeq.current++;
      setQuery("");
      setResults(null);
      if (res.level) {
        setExisting(res.level);
        setScreen("confirm");
      } else {
        setExisting(null);
        setScreen("result");
      }
    } catch {
      setError(L.errorTryAgain.en);
    } finally {
      setBusy(false);
    }
  }

  async function handleSave() {
    if (resultIndex === null) return;
    const badge = CAMBRIDGE_RESULTS[resultIndex];
    setBusy(true);
    setError(null);
    try {
      if (selected) {
        const res = await submitLevel({
          code,
          personId: selected.personId,
          sourceTest: badge.sourceTest,
          resultLabel: badge.label,
          // Only true once the student has seen and confirmed "Is this you?".
          confirmOverwrite: existing !== null,
        });
        if (handleGate(res.status)) return;
        if (res.status === "needs_confirmation") {
          // A level appeared since the check — show "Is this you?" first.
          await choosePerson(selected);
          return;
        }
        if (res.status === "saved") {
          clearStudentFields();
          setThanksName(res.firstName);
          setScreen("thanks");
        }
      } else {
        const res = await submitRequest({
          code,
          typedName,
          sourceTest: badge.sourceTest,
          resultLabel: badge.label,
        });
        if (handleGate(res.status)) return;
        if (res.status === "saved") {
          clearStudentFields();
          setThanksName(null);
          setScreen("thanks");
        }
      }
    } catch {
      setError(L.errorTryAgain.en);
    } finally {
      setBusy(false);
    }
  }

  // Clears who/what was submitted before the thank-you screen shows, so
  // nothing about the previous student lingers in memory.
  function clearStudentFields() {
    setSelected(null);
    setExisting(null);
    setTypedName("");
    setResultIndex(null);
  }

  return (
    <div className="level-page">
      <BilingualBlock as="div" className="level-title" text={L.pageTitle} />

      {screen === "code" && (
        <form onSubmit={handleCode} className="level-screen">
          <label htmlFor="classCode" className="level-label">
            <BilingualBlock as="strong" text={L.classCode} />
          </label>
          <input
            id="classCode"
            className="level-input"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />
          <BilingualBlock className="level-hint" text={L.classCodeHint} />
          {error && <p className="level-error">{error}</p>}
          <button type="submit" className="level-btn level-btn-primary" disabled={busy || !codeInput.trim()}>
            OK
          </button>
        </form>
      )}

      {screen === "find" && (
        <div className="level-screen">
          <label htmlFor="findName" className="level-label">
            <BilingualBlock as="strong" text={L.findName} />
          </label>
          <input
            id="findName"
            className="level-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />
          <BilingualBlock className="level-hint" text={L.findNameHint} />
          {error && <p className="level-error">{error}</p>}
          {results && results.length > 0 && (
            <ul className="level-results">
              {results.map((r) => (
                <li key={r.personId}>
                  <button
                    type="button"
                    className="level-btn level-result"
                    onClick={() => choosePerson(r)}
                    disabled={busy}
                  >
                    {r.displayName}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim().length >= 2 && (
            <button
              type="button"
              className="level-link"
              onClick={() => {
                searchSeq.current++;
                setTypedName(query.trim());
                setQuery("");
                setResults(null);
                setError(null);
                setScreen("cantFind");
              }}
            >
              <BilingualInline text={L.cantFind} />
            </button>
          )}
        </div>
      )}

      {screen === "cantFind" && (
        <form
          className="level-screen"
          onSubmit={(e) => {
            e.preventDefault();
            if (typedName.trim().length >= 2) setScreen("result");
          }}
        >
          <label htmlFor="typedName" className="level-label">
            <BilingualBlock as="strong" text={L.typeFullName} />
          </label>
          <input
            id="typedName"
            className="level-input"
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            maxLength={100}
            autoComplete="off"
            autoFocus
          />
          <button type="submit" className="level-btn level-btn-primary" disabled={typedName.trim().length < 2}>
            OK
          </button>
          <button type="button" className="level-link" onClick={resetStudent}>
            <BilingualInline text={L.back} />
          </button>
        </form>
      )}

      {screen === "confirm" && selected && existing && (
        <div className="level-screen">
          <BilingualBlock as="strong" className="level-label" text={L.isThisYou} />
          <p className="level-person">{selected.displayName}</p>
          <BilingualBlock text={L.alreadyHaveLevel} />
          <p className="level-existing">
            <span className="level-chip" style={{ background: CEFR_COLOURS[existing.cefr] }}>
              {CEFR_DISPLAY[existing.cefr]}
            </span>
            {existing.testDate && <span> ({formatLevelDate(existing.testDate)})</span>}
          </p>
          <button type="button" className="level-btn level-btn-primary" onClick={() => setScreen("result")}>
            <BilingualInline text={L.yesUpdate} />
          </button>
          <button type="button" className="level-btn level-btn-secondary" onClick={resetStudent}>
            <BilingualInline text={L.notMe} />
          </button>
        </div>
      )}

      {screen === "result" && (
        <div className="level-screen">
          <p className="level-person">
            {selected ? selected.displayName : typedName.trim()} ✓{" "}
            <button type="button" className="level-link level-link-inline" onClick={resetStudent}>
              <BilingualInline text={L.notYouChange} />
            </button>
          </p>
          <BilingualBlock as="strong" className="level-label" text={L.chooseResult} />
          <BilingualBlock className="level-hint" text={L.chooseResultHint} />
          <div className="level-badges" role="radiogroup">
            {CAMBRIDGE_RESULTS.map((r, i) => (
              <button
                key={r.label}
                type="button"
                role="radio"
                aria-checked={resultIndex === i}
                className={`level-badge-choice${resultIndex === i ? " is-selected" : ""}`}
                style={{ ["--badge" as string]: CEFR_COLOURS[r.cefr] }}
                onClick={() => setResultIndex(i)}
              >
                {r.label}
              </button>
            ))}
          </div>
          {error && <p className="level-error">{error}</p>}
          <button
            type="button"
            className="level-btn level-btn-primary"
            onClick={handleSave}
            disabled={busy || resultIndex === null}
          >
            <BilingualInline text={L.save} />
          </button>
          <button type="button" className="level-link" onClick={() => setScreen("dontKnow")}>
            <BilingualInline text={L.dontKnow} />
          </button>
        </div>
      )}

      {screen === "dontKnow" && (
        <div className="level-screen">
          <BilingualBlock as="strong" className="level-label" text={L.askTeacher} />
          <button type="button" className="level-btn level-btn-secondary" onClick={() => setScreen("result")}>
            <BilingualInline text={L.back} />
          </button>
        </div>
      )}

      {screen === "thanks" && (
        <div className="level-screen level-thanks">
          <div className="level-tick" aria-hidden="true">
            ✓
          </div>
          {thanksName ? (
            <p className="level-thanks-text">
              {L.thankYou.en}, {thanksName}!
              {L.thankYou.my && (
                <span lang="my" className="lang-my">
                  {L.thankYou.my}
                </span>
              )}
            </p>
          ) : (
            <>
              <BilingualBlock className="level-thanks-text" text={{ en: `${L.thankYou.en}!`, my: L.thankYou.my }} />
              <BilingualBlock text={L.teacherWillAdd} />
            </>
          )}
          <button type="button" className="level-btn level-btn-primary" onClick={resetStudent}>
            <BilingualInline text={L.nextStudent} />
          </button>
        </div>
      )}
    </div>
  );
}
