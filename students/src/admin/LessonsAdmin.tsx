// /admin/lessons — tracks, lesson import, usage summary and lesson log.
// BUILD_SPEC_LESSONS.md §6.

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import Papa from "papaparse";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ENGOO_LEVELS, cefrForEngooLevel, isEngooLevel } from "../../convex/lib/engooLevels";
import { CEFR_DISPLAY } from "../../convex/lib/cambridgeResults";
import { canonicalEngooUrl, type LessonPool } from "../../convex/lib/lessons";
import LevelBadge from "../components/LevelBadge";
import { toCsv, downloadCsv } from "../lib/csv";
import { formatLevelDate } from "../lib/levels";

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ConvexError && typeof err.data === "string" ? err.data : fallback;
}

const POOL_NAME: Record<LessonPool, string> = { class: "Teacher queue", vault: "Study vault" };
const POOL_MOVE_WARNING: Record<LessonPool, string> = {
  vault: "Moving this track to the Study vault means teachers won't see it, and students may already have done these lessons.",
  class: "Moving this track to the teacher queue means students won't see it in the Study vault any more.",
};

export default function LessonsAdmin() {
  const [selectedTrackId, setSelectedTrackId] = useState<Id<"lessonTracks"> | null>(null);
  return (
    <div>
      <h1>Lessons</h1>
      <p className="text-secondary" style={{ marginBottom: "1.5rem" }}>
        Engoo lessons (titles and links only). Teacher-queue tracks show on{" "}
        <a href="/lessons" target="_blank" rel="noreferrer">
          /lessons
        </a>
        ; Study-vault tracks show on{" "}
        <a href="/study" target="_blank" rel="noreferrer">
          /study
        </a>
        . A track is in exactly one of the two.
      </p>
      <Tracks selectedTrackId={selectedTrackId} onSelect={setSelectedTrackId} />
      <ImportCatalogue />
      {selectedTrackId && <TrackLessons key={selectedTrackId} trackId={selectedTrackId} />}
      <UsageSummary />
      <LessonLog />
    </div>
  );
}

// ---------------------------------------------------------------------
// Tracks
// ---------------------------------------------------------------------

function Tracks({
  selectedTrackId,
  onSelect,
}: {
  selectedTrackId: Id<"lessonTracks"> | null;
  onSelect: (id: Id<"lessonTracks"> | null) => void;
}) {
  const tracks = useQuery(api.lessonsAdmin.listTracks, {});
  const upsertTrack = useMutation(api.lessonsAdmin.upsertTrack);
  const deleteTrack = useMutation(api.lessonsAdmin.deleteTrack);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  type Track = NonNullable<typeof tracks>[number];

  async function update(t: Track, changes: Partial<Pick<Track, "pool" | "sequenced" | "active">>) {
    if (changes.pool && changes.pool !== t.pool && !window.confirm(POOL_MOVE_WARNING[changes.pool])) return;
    setError(null);
    try {
      await upsertTrack({
        trackId: t._id,
        name: t.name,
        courseName: t.courseName,
        engooLevel: t.engooLevel,
        pool: changes.pool ?? t.pool,
        sequenced: changes.sequenced ?? t.sequenced,
        sortOrder: t.sortOrder,
        active: changes.active ?? t.active,
      });
    } catch (err) {
      setError(errorMessage(err, "Could not save the track."));
    }
  }

  async function remove(t: Track) {
    if (!window.confirm(`Delete "${t.name}" and its lessons? If any lesson has been taught, the track is deactivated instead.`))
      return;
    setError(null);
    try {
      const result = await deleteTrack({ trackId: t._id });
      setMessage(result === "deleted" ? `Deleted "${t.name}".` : `"${t.name}" has been taught, so it was deactivated instead.`);
      if (result === "deleted" && selectedTrackId === t._id) onSelect(null);
    } catch (err) {
      setError(errorMessage(err, "Could not delete the track."));
    }
  }

  return (
    <div className="card">
      <h2>Tracks</h2>
      {tracks === undefined ? (
        <p>Loading...</p>
      ) : (
        <>
          {tracks.length === 0 && (
            <p style={{ marginBottom: "0.75rem" }}>
              No tracks yet. Upload the Engoo catalogue below to create them.
            </p>
          )}
          {tracks.length > 0 && (
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Track</th>
                    <th>Engoo</th>
                    <th>CEFR</th>
                    <th>Pool</th>
                    <th>Sequenced</th>
                    <th>Active</th>
                    <th>Lessons</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {tracks.map((t) => (
                    <tr key={t._id} style={t._id === selectedTrackId ? { background: "var(--ink-04)" } : undefined}>
                      <td style={{ minWidth: 220 }}>
                        {t.name}
                        {t.name !== t.courseName && !t.name.startsWith(t.courseName) && (
                          <div className="text-secondary">{t.courseName}</div>
                        )}
                      </td>
                      <td>{t.engooLevel}</td>
                      <td>
                        <LevelBadge cefr={t.cefr} />
                      </td>
                      <td>
                        <select
                          className="input"
                          value={t.pool}
                          onChange={(e) => update(t, { pool: e.target.value as LessonPool })}
                        >
                          <option value="class">{POOL_NAME.class}</option>
                          <option value="vault">{POOL_NAME.vault}</option>
                        </select>
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label="Sequenced"
                          checked={t.sequenced}
                          onChange={(e) => update(t, { sequenced: e.target.checked })}
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label="Active"
                          checked={t.active}
                          onChange={(e) => update(t, { active: e.target.checked })}
                        />
                      </td>
                      <td>
                        {t.lessonCount}
                        {t.inactiveLessonCount > 0 && <span className="text-secondary"> (+{t.inactiveLessonCount} off)</span>}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSelect(t._id)}>
                          Lessons
                        </button>{" "}
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(t)}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <AddTrack onAdded={(id) => onSelect(id)} />
        </>
      )}
      {message && <p className="text-success">{message}</p>}
      {error && <p className="text-error">{error}</p>}
    </div>
  );
}

function AddTrack({ onAdded }: { onAdded: (id: Id<"lessonTracks">) => void }) {
  const upsertTrack = useMutation(api.lessonsAdmin.upsertTrack);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [courseName, setCourseName] = useState("");
  const [engooLevel, setEngooLevel] = useState(1);
  const [pool, setPool] = useState<LessonPool>("class");
  const [sequenced, setSequenced] = useState(false);
  const [sortOrder, setSortOrder] = useState(1);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const id = await upsertTrack({ name, courseName, engooLevel, pool, sequenced, sortOrder, active: true });
      setName("");
      setOpen(false);
      onAdded(id);
    } catch (err) {
      setError(errorMessage(err, "Could not add the track."));
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: "0.75rem" }} onClick={() => setOpen(true)}>
        Add a track
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="card card-muted" style={{ marginTop: "1rem" }}>
      <h3 style={{ marginTop: 0 }}>Add a track</h3>
      <div className="field">
        <label htmlFor="track-name">Track name</label>
        <input id="track-name" className="input" placeholder="Conversation — Level 4" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="track-course">Course</label>
        <input id="track-course" className="input" placeholder="Conversation" value={courseName} onChange={(e) => setCourseName(e.target.value)} />
      </div>
      <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
        <div className="field">
          <label htmlFor="track-level">Engoo level</label>
          <select id="track-level" className="input" value={engooLevel} onChange={(e) => setEngooLevel(Number(e.target.value))}>
            {ENGOO_LEVELS.map((l) => (
              <option key={l.level} value={l.level}>
                {l.level} ({CEFR_DISPLAY[l.cefr]})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="track-pool">Pool</label>
          <select id="track-pool" className="input" value={pool} onChange={(e) => setPool(e.target.value as LessonPool)}>
            <option value="class">{POOL_NAME.class}</option>
            <option value="vault">{POOL_NAME.vault}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="track-order">Order in course</label>
          <input id="track-order" type="number" min={1} className="input" style={{ width: 90 }} value={sortOrder} onChange={(e) => setSortOrder(Number(e.target.value))} />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
          <input type="checkbox" checked={sequenced} onChange={(e) => setSequenced(e.target.checked)} />
          Sequenced (teach in order)
        </label>
      </div>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <button type="submit" className="btn btn-brand" disabled={!name.trim() || !courseName.trim()}>
          Add track
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && <p className="text-error">{error}</p>}
    </form>
  );
}

// ---------------------------------------------------------------------
// Whole-catalogue import (engoo-lessons.csv)
// ---------------------------------------------------------------------

const CATALOGUE_COLUMNS = ["course", "track", "engoo_level", "pool", "position", "title", "url"] as const;

interface CatalogueRow {
  line: number;
  track: string;
  courseName: string;
  engooLevel: number;
  pool: LessonPool;
  position: number;
  title: string;
  engooUrl: string; // canonical, or the raw text if invalid
  problem: string | null;
}

// Columns are found by header name, so their order doesn't matter and extra
// columns (series, engoo_lesson_no) are ignored. If a `cefr` column is
// present it must match the CEFR derived from the Engoo level.
function parseCatalogue(text: string): { rows: CatalogueRow[]; fileError: string | null } {
  const { data, meta } = Papa.parse<Record<string, string>>(text.trim(), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  const missing = CATALOGUE_COLUMNS.filter((c) => !meta.fields?.includes(c));
  if (missing.length) return { rows: [], fileError: `The file is missing these columns: ${missing.join(", ")}.` };

  const seen = new Set<string>();
  const firstOfTrack = new Map<string, CatalogueRow>();
  const rows = data.map((raw, i): CatalogueRow => {
    const cell = (c: string) => (raw[c] ?? "").trim();
    const engooLevel = Number(cell("engoo_level"));
    const position = Number(cell("position"));
    const pool = cell("pool").toLowerCase();
    const url = canonicalEngooUrl(cell("url"));
    const row: CatalogueRow = {
      line: i + 2,
      track: cell("track"),
      courseName: cell("course"),
      engooLevel,
      pool: pool as LessonPool,
      position,
      title: cell("title"),
      engooUrl: url ?? cell("url"),
      problem: null,
    };
    const first = firstOfTrack.get(row.track.toLowerCase());
    let problem: string | null = null;
    if (!row.track || !row.courseName) problem = "Track and course are required.";
    else if (!isEngooLevel(engooLevel)) problem = "Engoo level must be 1 to 10.";
    else if (pool !== "class" && pool !== "vault") problem = 'Pool must be "class" or "vault".';
    else if (raw.cefr?.trim() && raw.cefr.trim() !== CEFR_DISPLAY[cefrForEngooLevel(engooLevel)])
      problem = `CEFR "${raw.cefr.trim()}" doesn't match Engoo level ${engooLevel} (${CEFR_DISPLAY[cefrForEngooLevel(engooLevel)]}).`;
    else if (first && (first.courseName !== row.courseName || first.engooLevel !== engooLevel || first.pool !== pool))
      problem = `Different course, level or pool from this track's row ${first.line}.`;
    else if (!Number.isInteger(position) || position < 1) problem = "Position must be a whole number from 1.";
    else if (!row.title) problem = "Title is missing.";
    else if (!url) problem = "Not an Engoo lesson URL (https://engoo.com/app/lessons/…/…).";
    else if (seen.has(url)) problem = "This URL is in the file twice.";
    if (url) seen.add(url);
    if (!first && !problem) firstOfTrack.set(row.track.toLowerCase(), row);
    return { ...row, problem };
  });
  return { rows, fileError: rows.length ? null : "The file has no lesson rows." };
}

function ImportCatalogue() {
  const importCatalogue = useMutation(api.lessonsAdmin.importCatalogue);
  const tracks = useQuery(api.lessonsAdmin.listTracks, {});
  const [parsed, setParsed] = useState<ReturnType<typeof parseCatalogue> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const validUrls = useMemo(() => (parsed?.rows ?? []).filter((r) => !r.problem).map((r) => r.engooUrl), [parsed]);
  const existing = useQuery(api.lessonsAdmin.lookupUrls, parsed ? { urls: validUrls } : "skip");

  const rows = (parsed?.rows ?? []).map((r) => {
    const found = existing?.[r.engooUrl];
    const problem =
      r.problem ??
      (found && found.trackName.toLowerCase() !== r.track.toLowerCase() ? `Already in another track: ${found.trackName}.` : null);
    return { ...r, problem, isUpdate: Boolean(found) };
  });
  const problems = rows.filter((r) => r.problem);
  const existingNames = new Set((tracks ?? []).map((t) => t.name.toLowerCase()));

  // One summary line per track, in file order.
  const summary = new Map<
    string,
    { name: string; courseName: string; engooLevel: number; pool: LessonPool; isNew: boolean; added: number; updated: number }
  >();
  for (const r of rows) {
    if (r.problem) continue;
    const key = r.track.toLowerCase();
    const s = summary.get(key) ?? {
      name: r.track,
      courseName: r.courseName,
      engooLevel: r.engooLevel,
      pool: r.pool,
      isNew: !existingNames.has(key),
      added: 0,
      updated: 0,
    };
    if (r.isUpdate) s.updated++;
    else s.added++;
    summary.set(key, s);
  }

  async function onFile(file: File | undefined) {
    setMessage(null);
    setError(null);
    setParsed(file ? parseCatalogue(await file.text()) : null);
  }

  async function save() {
    setError(null);
    setSaving(true);
    try {
      const result = await importCatalogue({
        rows: rows.map((r) => ({
          track: r.track,
          courseName: r.courseName,
          engooLevel: r.engooLevel,
          pool: r.pool,
          position: r.position,
          title: r.title,
          engooUrl: r.engooUrl,
        })),
      });
      setMessage(
        `Saved: ${result.tracksCreated} new tracks (of ${result.tracksTotal} in the file), ${result.inserted} new lessons, ${result.updated} updated.`
      );
      setParsed(null);
    } catch (err) {
      setError(errorMessage(err, "Could not import the catalogue."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card">
      <h2>Import the Engoo catalogue</h2>
      <p className="text-secondary" style={{ marginBottom: "0.5rem" }}>
        Upload <code>engoo-lessons.csv</code>: one row per lesson with the columns{" "}
        <code>course, track, engoo_level, pool, position, title, url</code> (others are ignored). Tracks are matched by name; any
        that don&apos;t exist are created from the file. Existing tracks keep their settings and only their lessons are updated.
        Re-uploading never duplicates anything. New tracks start unsequenced: tick <strong>Sequenced</strong> above for
        English for Young Learners Levels 1–3.
      </p>
      <label className="btn btn-secondary btn-sm">
        Upload CSV
        <input
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>

      {parsed?.fileError && <p className="text-error">{parsed.fileError}</p>}
      {parsed && !parsed.fileError && (
        <>
          {problems.length > 0 && (
            <div style={{ marginTop: "0.75rem" }}>
              <p className="text-error">
                {problems.length} row(s) need fixing in the file before it can be saved:
              </p>
              <ul className="text-error" style={{ fontSize: 13 }}>
                {problems.slice(0, 50).map((r) => (
                  <li key={r.line}>
                    Row {r.line} ({r.title || "no title"}): {r.problem}
                  </li>
                ))}
                {problems.length > 50 && <li>…and {problems.length - 50} more.</li>}
              </ul>
            </div>
          )}
          <div style={{ overflowX: "auto" }}>
            <table className="tbl" style={{ marginTop: "0.75rem" }}>
              <thead>
                <tr>
                  <th>Track</th>
                  <th>Engoo</th>
                  <th>CEFR</th>
                  <th>Pool</th>
                  <th>New or existing</th>
                  <th>New lessons</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {[...summary.values()].map((t) => (
                  <tr key={t.name}>
                    <td style={{ minWidth: 220 }}>
                      {t.name}
                      <div className="text-secondary">{t.courseName}</div>
                    </td>
                    <td>{t.engooLevel}</td>
                    <td>
                      <LevelBadge cefr={cefrForEngooLevel(t.engooLevel)} />
                    </td>
                    <td>{POOL_NAME[t.pool]}</td>
                    <td>{t.isNew ? "New" : "Existing"}</td>
                    <td>{t.added}</td>
                    <td>{t.updated}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: "0.75rem" }}>
            <button
              type="button"
              className="btn btn-brand"
              disabled={rows.length === 0 || problems.length > 0 || existing === undefined || tracks === undefined || saving}
              onClick={save}
            >
              {saving ? "Saving…" : `Save ${rows.length} lessons in ${summary.size} tracks`}
            </button>
          </div>
        </>
      )}
      {message && <p className="text-success">{message}</p>}
      {error && <p className="text-error">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------
// One track's lessons + import
// ---------------------------------------------------------------------

function TrackLessons({ trackId }: { trackId: Id<"lessonTracks"> }) {
  const tracks = useQuery(api.lessonsAdmin.listTracks, {});
  const lessons = useQuery(api.lessonsAdmin.listLessons, { trackId });
  const setLessonActive = useMutation(api.lessonsAdmin.setLessonActive);
  const deleteLesson = useMutation(api.lessonsAdmin.deleteLesson);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const track = tracks?.find((t) => t._id === trackId);
  const found = !!track;
  // The tracks table is long — bring the chosen track's panel into view.
  useEffect(() => {
    if (found) panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [found]);
  if (!track) return null;

  async function remove(id: Id<"lessons">, title: string) {
    if (!window.confirm(`Delete "${title}"? If it has been taught, it is deactivated instead.`)) return;
    setError(null);
    try {
      await deleteLesson({ lessonId: id });
    } catch (err) {
      setError(errorMessage(err, "Could not delete the lesson."));
    }
  }

  return (
    <div className="card" ref={panel}>
      <h2>
        {track.name} <LevelBadge cefr={track.cefr} />
      </h2>
      <p className="text-secondary" style={{ marginBottom: "0.75rem" }}>
        {POOL_NAME[track.pool]} · Engoo level {track.engooLevel} · {track.sequenced ? "sequenced" : "any order"}
      </p>
      <ImportLessons trackId={trackId} />
      {lessons === undefined ? (
        <p>Loading...</p>
      ) : lessons.length === 0 ? (
        <p className="text-secondary">No lessons yet. Paste them above.</p>
      ) : (
        <table className="tbl" style={{ marginTop: "1rem" }}>
          <thead>
            <tr>
              <th>#</th>
              <th>Title</th>
              <th>Taught</th>
              <th>Active</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lessons.map((l) => (
              <tr key={l._id} style={l.active ? undefined : { opacity: 0.55 }}>
                <td>{l.position}</td>
                <td>
                  <a href={l.engooUrl} target="_blank" rel="noopener noreferrer">
                    {l.title}
                  </a>
                </td>
                <td>{l.logCount}</td>
                <td>
                  <input
                    type="checkbox"
                    aria-label="Active"
                    checked={l.active}
                    onChange={(e) => setLessonActive({ lessonId: l._id, active: e.target.checked })}
                  />
                </td>
                <td>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(l._id, l.title)}>
                    Delete
                  </button>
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

interface ParsedRow {
  line: number;
  position: number;
  title: string;
  engooUrl: string; // canonical, or the raw text if invalid
  problem: string | null;
}

// Accepts `position <TAB> title <TAB> engoo URL` (pasted) or the same as CSV.
// A header row ("position, title, url") is skipped.
function parseRows(text: string): ParsedRow[] {
  const { data } = Papa.parse<string[]>(text.trim(), { delimiter: "", skipEmptyLines: "greedy" });
  const rows: ParsedRow[] = [];
  const seen = new Set<string>();
  data.forEach((cells, i) => {
    const [rawPos = "", rawTitle = "", rawUrl = ""] = cells.map((c) => c.trim());
    if (i === 0 && !/^\d+$/.test(rawPos) && /position|#|no/i.test(rawPos)) return; // header
    const position = Number(rawPos);
    const url = canonicalEngooUrl(rawUrl);
    let problem: string | null = null;
    if (!Number.isInteger(position) || position < 1) problem = "Position must be a whole number from 1.";
    else if (!rawTitle) problem = "Title is missing.";
    else if (!url) problem = "Not an Engoo lesson URL (https://engoo.com/app/lessons/…/…).";
    else if (seen.has(url)) problem = "This URL is in the list twice.";
    if (url) seen.add(url);
    rows.push({ line: i + 1, position, title: rawTitle, engooUrl: url ?? rawUrl, problem });
  });
  return rows;
}

function ImportLessons({ trackId }: { trackId: Id<"lessonTracks"> }) {
  const importLessons = useMutation(api.lessonsAdmin.importLessons);
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<ParsedRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const validUrls = useMemo(() => (parsed ?? []).filter((r) => !r.problem).map((r) => r.engooUrl), [parsed]);
  const existing = useQuery(api.lessonsAdmin.lookupUrls, parsed ? { urls: validUrls } : "skip");

  const rows = (parsed ?? []).map((r) => {
    const found = existing?.[r.engooUrl];
    const problem =
      r.problem ?? (found && found.trackId !== trackId ? `Already in another track: ${found.trackName}.` : null);
    return { ...r, problem, status: found ? "update" : "new" };
  });
  const problems = rows.filter((r) => r.problem).length;

  function preview(source: string) {
    setMessage(null);
    setError(null);
    setParsed(source.trim() ? parseRows(source) : null);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    const content = await file.text();
    setText(content);
    preview(content);
  }

  async function save() {
    setError(null);
    try {
      const { inserted, updated } = await importLessons({
        trackId,
        rows: rows.map((r) => ({ position: r.position, title: r.title, engooUrl: r.engooUrl })),
      });
      setMessage(`Saved: ${inserted} new, ${updated} updated.`);
      setText("");
      setParsed(null);
    } catch (err) {
      setError(errorMessage(err, "Could not import the lessons."));
    }
  }

  return (
    <div className="card card-muted">
      <h3 style={{ marginTop: 0 }}>Import lessons</h3>
      <p className="text-secondary" style={{ marginBottom: "0.5rem" }}>
        One lesson per line: <code>position⇥title⇥Engoo URL</code> (copy three columns from a spreadsheet), or upload the same as
        CSV. Re-importing updates titles and positions; nothing is duplicated. Query strings are removed.
      </p>
      <textarea
        className="input"
        rows={6}
        style={{ width: "100%", fontFamily: "var(--mono)", fontSize: 12 }}
        placeholder={"1\tThe Alphabet: A to M\thttps://engoo.com/app/lessons/…/…"}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginTop: "0.5rem", flexWrap: "wrap" }}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={!text.trim()} onClick={() => preview(text)}>
          Preview
        </button>
        <label className="btn btn-secondary btn-sm">
          Upload CSV
          <input type="file" accept=".csv,.tsv,.txt,text/csv" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
      </div>

      {parsed && (
        <>
          <table className="tbl" style={{ marginTop: "0.75rem" }}>
            <thead>
              <tr>
                <th>#</th>
                <th>Title</th>
                <th>URL</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.line}>
                  <td>{Number.isFinite(r.position) ? r.position : "?"}</td>
                  <td>{r.title}</td>
                  <td style={{ fontSize: 12, wordBreak: "break-all" }}>{r.engooUrl}</td>
                  <td>{r.problem ? <span className="text-error">{r.problem}</span> : r.status === "update" ? "Update" : "New"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginTop: "0.75rem", display: "flex", gap: "0.75rem", alignItems: "center" }}>
            <button
              type="button"
              className="btn btn-brand"
              disabled={rows.length === 0 || problems > 0 || existing === undefined}
              onClick={save}
            >
              Save {rows.length} lessons
            </button>
            {problems > 0 && <span className="text-error">Fix the {problems} row(s) in red, then preview again.</span>}
          </div>
        </>
      )}
      {message && <p className="text-success">{message}</p>}
      {error && <p className="text-error">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------
// Usage summary & lesson log
// ---------------------------------------------------------------------

function UsageSummary() {
  const usage = useQuery(api.lessonsAdmin.usageSummary, {});
  return (
    <div className="card">
      <h2>Lessons left per teacher</h2>
      <p className="text-secondary" style={{ marginBottom: "0.75rem" }}>
        Teacher-queue tracks only. A teacher appears under a track once they've taught a lesson from it.
      </p>
      {usage === undefined ? (
        <p>Loading...</p>
      ) : usage.length === 0 ? (
        <p className="text-secondary">No active teacher-queue tracks.</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Track</th>
              <th>Lessons</th>
              <th>Teacher · left</th>
            </tr>
          </thead>
          <tbody>
            {usage.map((u) => (
              <tr key={u.trackId}>
                <td>
                  {u.trackName} <LevelBadge cefr={u.cefr} />
                </td>
                <td>{u.total}</td>
                <td>
                  {u.teachers.length === 0 ? (
                    <span className="text-secondary">—</span>
                  ) : (
                    u.teachers.map((t) => (
                      <div key={t.teacherName} className={t.left <= 5 ? "text-error" : undefined}>
                        {t.teacherName} · {t.left} left
                      </div>
                    ))
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function LessonLog() {
  const teachers = useQuery(api.lessonsAdmin.listTeachers, {});
  const tracks = useQuery(api.lessonsAdmin.listTracks, {});
  const deleteLog = useMutation(api.lessonsAdmin.deleteLog);
  const [teacherId, setTeacherId] = useState("");
  const [courseName, setCourseName] = useState("");
  const [trackId, setTrackId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const logs = useQuery(api.lessonsAdmin.listLogs, {
    teacherId: (teacherId || undefined) as Id<"people"> | undefined,
    courseName: courseName || undefined,
    trackId: (trackId || undefined) as Id<"lessonTracks"> | undefined,
    from: from || undefined,
    to: to || undefined,
  });
  const courses = [...new Set((tracks ?? []).map((t) => t.courseName))].sort();

  async function remove(id: Id<"lessonLogs">) {
    if (!window.confirm("Delete this log? The lesson goes back into that teacher's queue.")) return;
    await deleteLog({ logId: id });
  }

  function exportCsv() {
    if (!logs?.length) return;
    downloadCsv(
      `lesson-log-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        logs.map((l) => ({
          date: l.taughtOn,
          teacher: l.teacherName,
          course: l.courseName,
          track: l.trackName,
          engooLevel: l.engooLevel ?? "",
          cefr: l.cefr ?? "",
          lessonTitle: l.lessonTitle,
          engooUrl: l.engooUrl,
        }))
      )
    );
  }

  return (
    <div className="card">
      <h2>Lesson log</h2>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
        <select className="input" aria-label="Teacher" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
          <option value="">All teachers</option>
          {teachers?.map((t) => (
            <option key={t._id} value={t._id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          className="input"
          aria-label="Course"
          value={courseName}
          onChange={(e) => {
            setCourseName(e.target.value);
            setTrackId("");
          }}
        >
          <option value="">All courses</option>
          {courses.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className="input" aria-label="Track" value={trackId} onChange={(e) => setTrackId(e.target.value)}>
          <option value="">All tracks</option>
          {tracks
            ?.filter((t) => !courseName || t.courseName === courseName)
            .map((t) => (
              <option key={t._id} value={t._id}>
                {t.name}
              </option>
            ))}
        </select>
        <input className="input" type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input className="input" type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} />
        <button type="button" className="btn btn-secondary" disabled={!logs?.length} onClick={exportCsv}>
          Export CSV
        </button>
      </div>
      {logs === undefined ? (
        <p>Loading...</p>
      ) : logs.length === 0 ? (
        <p className="text-secondary">No lessons logged{teacherId || courseName || trackId || from || to ? " for these filters" : " yet"}.</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Teacher</th>
              <th>Track</th>
              <th>Lesson</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l._id}>
                <td style={{ whiteSpace: "nowrap" }}>{formatLevelDate(l.taughtOn)}</td>
                <td>{l.teacherName}</td>
                <td>
                  {l.trackName} {l.cefr && <LevelBadge cefr={l.cefr} />}
                </td>
                <td>
                  {l.engooUrl ? (
                    <a href={l.engooUrl} target="_blank" rel="noopener noreferrer">
                      {l.lessonTitle}
                    </a>
                  ) : (
                    l.lessonTitle
                  )}
                </td>
                <td>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(l._id)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
