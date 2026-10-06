import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { CEFR_LEVELS, CEFR_DISPLAY, type Cefr } from "../../convex/lib/cambridgeResults";
import LevelBadge from "../components/LevelBadge";
import { CEFR_COLOURS, formatLevelDate } from "../lib/levels";
import { toCsv, downloadCsv } from "../lib/csv";

type LevelOrNone = Cefr | "none";
const ALL_LEVELS: LevelOrNone[] = [...CEFR_LEVELS, "none"];

function levelName(level: LevelOrNone) {
  return level === "none" ? "No level yet" : CEFR_DISPLAY[level];
}

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ConvexError && typeof err.data === "string" ? err.data : fallback;
}

export default function Levels() {
  return (
    <div>
      <div className="no-print">
        <h1>English levels</h1>
        <p className="text-secondary" style={{ marginBottom: "1.5rem" }}>
          Students record their Cambridge "Test your English" result at{" "}
          <a href="/level" target="_blank" rel="noreferrer">
            /level
          </a>{" "}
          using the class code below.
        </p>
        <Summary />
        <ClassCode />
        <RequestQueue />
        <Unverified />
      </div>
      <ClassLists />
    </div>
  );
}

function Summary() {
  const counts = useQuery(api.levels.counts, {});
  return (
    <div className="card">
      <h2>Approved students per level</h2>
      {counts === undefined ? (
        <p>Loading...</p>
      ) : (
        <div className="level-tiles">
          {ALL_LEVELS.map((level) => (
            <div
              key={level}
              className="level-tile"
              style={{ background: level === "none" ? "var(--ink-56)" : CEFR_COLOURS[level] }}
            >
              <div className="level-tile-count">{counts[level]}</div>
              <div className="level-tile-label">{levelName(level)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ClassCode() {
  const current = useQuery(api.levels.getFormCode, {});
  const setFormCode = useMutation(api.levels.setFormCode);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    try {
      await setFormCode({ code });
      setCode("");
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err, "Could not save the code."));
    }
  }

  return (
    <div className="card">
      <h2>Class code</h2>
      <p style={{ marginBottom: "0.75rem" }}>
        Current code:{" "}
        {current === undefined ? "…" : current ? <strong>{current.toUpperCase()}</strong> : (
          <span className="text-error">not set — the form can't be used until you set one</span>
        )}
      </p>
      <p className="text-secondary" style={{ marginBottom: "0.75rem" }}>
        Not case-sensitive. Changing it sends any open form back to the code screen on its next step.
      </p>
      <form onSubmit={handleSave} style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
        <input
          className="input"
          placeholder="New code, e.g. RICE"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button type="submit" className="btn btn-brand" disabled={code.trim().length < 3}>
          {current ? "Change code" : "Set code"}
        </button>
      </form>
      {error && <p className="text-error">{error}</p>}
      {saved && <p className="text-success">Saved.</p>}
    </div>
  );
}

function RequestQueue() {
  const requests = useQuery(api.levels.pendingRequests, {});
  const people = useQuery(api.people.listAll, { approvalStatus: "approved" });

  return (
    <div className="card">
      <h2>"I can't find my name" ({requests?.length ?? "…"})</h2>
      {requests && requests.length === 0 && <p className="text-secondary">Nothing waiting.</p>}
      {requests?.map((r) => (
        <RequestRow key={r._id} request={r} people={people} />
      ))}
    </div>
  );
}

function RequestRow({ request, people }: { request: Doc<"levelRequests">; people: Doc<"people">[] | undefined }) {
  const resolveRequest = useMutation(api.levels.resolveRequest);
  const [search, setSearch] = useState("");
  const [personId, setPersonId] = useState<Id<"people"> | "">("");
  const [error, setError] = useState<string | null>(null);

  const term = search.trim().toLowerCase();
  const matches =
    term.length >= 2 && people
      ? people
          .filter((p) =>
            [p.name, p.nickname, ...p.aliases].some((n) => n?.toLowerCase().includes(term))
          )
          .slice(0, 10)
      : [];

  async function resolve(action: "link" | "ignore") {
    setError(null);
    try {
      await resolveRequest({ requestId: request._id, action, personId: personId || undefined });
    } catch (err) {
      setError(errorMessage(err, "Could not resolve this request."));
    }
  }

  return (
    <div style={{ borderTop: "1px solid var(--ink-08)", padding: "12px 0" }}>
      <p style={{ marginBottom: 8 }}>
        <strong>{request.typedName}</strong> · <LevelBadge cefr={request.cefr} /> {request.resultLabel} ·{" "}
        <span className="text-secondary">{formatLevelDate(new Date(request.createdAt).toISOString().slice(0, 10))}</span>
      </p>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        <input
          className="input"
          placeholder="Search people to link…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPersonId("");
          }}
        />
        {matches.length > 0 && (
          <select className="input" value={personId} onChange={(e) => setPersonId(e.target.value as Id<"people">)}>
            <option value="">Choose ({matches.length})…</option>
            {matches.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
                {p.nickname ? ` (${p.nickname})` : ""}
                {p.camp ? ` — ${p.camp}` : ""}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="btn btn-sm btn-brand" disabled={!personId} onClick={() => resolve("link")}>
          Link
        </button>
        <Link to={`/admin/people/new?fromRequest=${request._id}`} className="btn btn-sm btn-secondary">
          Create
        </Link>
        <button type="button" className="btn btn-sm btn-secondary" onClick={() => resolve("ignore")}>
          Ignore
        </button>
      </div>
      {error && <p className="text-error">{error}</p>}
    </div>
  );
}

function Unverified() {
  const records = useQuery(api.levels.unverifiedRecords, {});
  const verifyRecord = useMutation(api.levels.verifyRecord);
  const deleteRecord = useMutation(api.levels.deleteRecord);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<Id<"levelRecords"> | null>(null);

  return (
    <div className="card">
      <h2>Unverified self-reported levels ({records?.length ?? "…"})</h2>
      <p className="text-secondary" style={{ marginBottom: "0.75rem" }}>
        Delete reverts the student to their previous level (or none).
      </p>
      {records && records.length === 0 && <p className="text-secondary">Nothing to check.</p>}
      {records && records.length > 0 && (
        <table className="tbl">
          <thead>
            <tr>
              <th>Entered</th>
              <th>Name</th>
              <th>Result</th>
              <th>Was</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r._id}>
                <td>{formatLevelDate(r.testDate)}</td>
                <td>
                  <Link to={`/admin/people/${r.personId}`} className="btn-link-plain">
                    {r.personName}
                  </Link>
                </td>
                <td>
                  <LevelBadge cefr={r.cefr} /> {r.resultLabel}
                </td>
                <td>{r.supersededPreviousLevel ? <LevelBadge cefr={r.supersededPreviousLevel} /> : "—"}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => verifyRecord({ recordId: r._id }).catch((err) => setError(errorMessage(err, "Could not verify.")))}
                  >
                    Verify
                  </button>{" "}
                  {confirmDeleteId === r._id ? (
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
                    </button>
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
      {error && <p className="text-error">{error}</p>}
    </div>
  );
}

function ClassLists() {
  const [selected, setSelected] = useState<LevelOrNone[]>([]);
  const rows = useQuery(api.levels.classList, selected.length ? { levels: selected } : "skip");

  function toggle(level: LevelOrNone) {
    setSelected((prev) =>
      prev.includes(level) ? prev.filter((l) => l !== level) : ALL_LEVELS.filter((l) => l === level || prev.includes(l))
    );
  }

  function exportCsv() {
    if (!rows) return;
    downloadCsv(
      `class-list-${selected.join("-")}.csv`,
      toCsv(
        rows.map((r) => ({
          name: r.name,
          nickname: r.nickname,
          currentLevel: r.currentLevel ?? "",
          levelDate: r.levelDate,
          resultLabel: r.resultLabel,
          sourceTest: r.sourceTest,
          verified: r.verified === null ? "" : r.verified ? "yes" : "no",
          camp: r.camp,
          town: r.town,
        }))
      )
    );
  }

  return (
    <>
      <div className="card no-print">
        <h2>Class lists</h2>
        <div className="level-filter">
          {ALL_LEVELS.map((level) => (
            <label key={level}>
              <input type="checkbox" checked={selected.includes(level)} onChange={() => toggle(level)} />
              {levelName(level)}
            </label>
          ))}
        </div>
        {selected.length === 0 && <p className="text-secondary">Pick one or more levels.</p>}
        {selected.length > 0 && rows === undefined && <p>Loading...</p>}
        {rows && (
          <>
            <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem" }}>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => window.print()} disabled={!rows.length}>
                Print
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={exportCsv} disabled={!rows.length}>
                Export CSV ({rows.length})
              </button>
            </div>
            {rows.length === 0 ? (
              <p className="text-secondary">No approved students at these levels.</p>
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Nickname</th>
                    <th>Level</th>
                    <th>Camp</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.personId}>
                      <td>
                        <Link to={`/admin/people/${r.personId}`} className="btn-link-plain">
                          {r.name}
                        </Link>
                      </td>
                      <td>{r.nickname}</td>
                      <td>
                        {r.currentLevel ? <LevelBadge cefr={r.currentLevel} unverified={r.verified === false} /> : "—"}
                      </td>
                      <td>{r.camp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>

      {rows && rows.length > 0 && (
        <div className="print-only class-list-print">
          {selected.map((level) => {
            const group = rows.filter((r) => (r.currentLevel ?? "none") === level);
            if (group.length === 0) return null;
            return (
              <section key={level}>
                <h2>
                  {levelName(level)} ({group.length})
                </h2>
                <ol>
                  {group.map((r) => (
                    <li key={r.personId}>
                      {r.name}
                      {r.nickname ? ` (${r.nickname})` : ""}
                      {r.camp ? ` — ${r.camp}` : ""}
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
