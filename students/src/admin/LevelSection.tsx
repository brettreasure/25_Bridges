import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  CAMBRIDGE_RESULTS,
  CEFR_LEVELS,
  CEFR_DISPLAY,
  SOURCE_TEST_DISPLAY,
  type Cefr,
  type SourceTest,
} from "../../convex/lib/cambridgeResults";
import LevelBadge from "../components/LevelBadge";
import { formatLevelDate } from "../lib/levels";

const SOURCE_TESTS = Object.keys(SOURCE_TEST_DISPLAY) as SourceTest[];

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ConvexError && typeof err.data === "string" ? err.data : fallback;
}

export default function LevelSection({ personId }: { personId: Id<"people"> }) {
  const records = useQuery(api.levels.listForPerson, { personId });
  const addRecord = useMutation(api.levels.addRecord);
  const verifyRecord = useMutation(api.levels.verifyRecord);
  const deleteRecord = useMutation(api.levels.deleteRecord);

  const [cefr, setCefr] = useState<Cefr | "">("");
  const [sourceTest, setSourceTest] = useState<SourceTest>("teacher_assessment");
  const [resultLabel, setResultLabel] = useState("");
  const [testDate, setTestDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<Id<"levelRecords"> | null>(null);

  const badgesForTest = CAMBRIDGE_RESULTS.filter((r) => r.sourceTest === sourceTest);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!cefr) return;
    setError(null);
    setSubmitting(true);
    try {
      await addRecord({
        personId,
        cefr,
        sourceTest,
        resultLabel: resultLabel || undefined,
        testDate,
        notes: notes || undefined,
      });
      setCefr("");
      setResultLabel("");
      setNotes("");
    } catch (err) {
      setError(errorMessage(err, "Could not add level."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ textAlign: "left" }}>
      <h2>English level history</h2>

      {records === undefined && <p>Loading...</p>}
      {records && records.length === 0 && <p className="text-secondary">No level recorded yet.</p>}
      {records && records.length > 0 && (
        <table className="tbl" style={{ marginBottom: "1rem" }}>
          <thead>
            <tr>
              <th>Date</th>
              <th>Level</th>
              <th>Result</th>
              <th>Test</th>
              <th>Source</th>
              <th>Verified</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r._id}>
                <td>{formatLevelDate(r.testDate)}</td>
                <td>
                  <LevelBadge cefr={r.cefr} />
                </td>
                <td>{r.resultLabel ?? ""}</td>
                <td>{SOURCE_TEST_DISPLAY[r.sourceTest]}</td>
                <td title={r.notes}>{r.entrySource === "self_form" ? "Self" : "Teacher"}</td>
                <td>{r.verified ? "Yes" : "No"}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {!r.verified && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => verifyRecord({ recordId: r._id }).catch((err) => setError(errorMessage(err, "Could not verify.")))}
                    >
                      Verify
                    </button>
                  )}{" "}
                  {confirmDeleteId === r._id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() =>
                          deleteRecord({ recordId: r._id })
                            .catch((err) => setError(errorMessage(err, "Could not delete.")))
                            .finally(() => setConfirmDeleteId(null))
                        }
                      >
                        Confirm delete
                      </button>{" "}
                      <button type="button" className="btn btn-sm btn-secondary" onClick={() => setConfirmDeleteId(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDeleteId(r._id)}>
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 style={{ fontSize: 16 }}>Add level</h3>
      <form onSubmit={handleAdd} style={{ display: "flex", gap: "0.75rem", alignItems: "flex-end", flexWrap: "wrap" }}>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>Level</label>
          <select className="input" value={cefr} onChange={(e) => setCefr(e.target.value as Cefr | "")} required>
            <option value="">Choose…</option>
            {CEFR_LEVELS.map((l) => (
              <option key={l} value={l}>
                {CEFR_DISPLAY[l]}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>Test</label>
          <select
            className="input"
            value={sourceTest}
            onChange={(e) => {
              setSourceTest(e.target.value as SourceTest);
              setResultLabel("");
            }}
          >
            {SOURCE_TESTS.map((s) => (
              <option key={s} value={s}>
                {SOURCE_TEST_DISPLAY[s]}
              </option>
            ))}
          </select>
        </div>
        {badgesForTest.length > 0 && (
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Result (optional)</label>
            <select
              className="input"
              value={resultLabel}
              onChange={(e) => {
                setResultLabel(e.target.value);
                const match = badgesForTest.find((b) => b.label === e.target.value);
                if (match) setCefr(match.cefr);
              }}
            >
              <option value="">—</option>
              {badgesForTest.map((b) => (
                <option key={b.label} value={b.label}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field" style={{ marginBottom: 0 }}>
          <label>Date</label>
          <input className="input" type="date" value={testDate} onChange={(e) => setTestDate(e.target.value)} required />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>Notes (admin only)</label>
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-brand" disabled={submitting || !cefr}>
          Add level
        </button>
      </form>
      {error && <p className="text-error">{error}</p>}
    </div>
  );
}
