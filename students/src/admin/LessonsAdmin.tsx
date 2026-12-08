// /admin/lessons — tracks, lesson import, usage summary and lesson log.
// BUILD_SPEC_LESSONS.md §6.

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import Papa from "papaparse";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ENGOO_LEVELS } from "../../convex/lib/engooLevels";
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
  const seedTracks = useMutation(api.lessonsAdmin.seedTracks);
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

  async function seed() {
    setError(null);
    try {
      const { created, skipped } = await seedTracks({});
      setMessage(`Created ${created} starter tracks${skipped ? ` (${skipped} already existed)` : ""}.`);
    } catch (err) {
      setError(errorMessage(err, "Could not create the starter tracks."));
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
              No tracks yet.{" "}
              <button type="button" className="btn btn-brand btn-sm" onClick={seed}>
                Create the starter tracks
              </button>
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
