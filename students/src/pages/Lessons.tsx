// /lessons — the teacher's own lesson queue and archive. BUILD_SPEC_LESSONS.md §4.
// Rendered inside PortalShell (teachers sign in through the portal).

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CEFR_DISPLAY } from "../../convex/lib/cambridgeResults";
import { PRIMARY_COURSE, RUNNING_LOW_AT } from "../../convex/lib/lessons";
import LevelBadge from "../components/LevelBadge";
import { formatLevelDate } from "../lib/levels";
import "./Lessons.css";

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ConvexError && typeof err.data === "string" ? err.data : fallback;
}

interface LessonRef {
  _id: Id<"lessons">;
  title: string;
  engooUrl: string;
}

interface Toast {
  logId: Id<"lessonLogs">;
  title: string;
}

// A teacher's own convenience — the last course and track they opened.
const LAST_KEY = "25bridges.lessons.last";
interface LastChoice {
  courseName?: string;
  trackId?: Id<"lessonTracks">;
}
function readLast(): LastChoice {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) ?? "{}") as LastChoice;
  } catch {
    return {};
  }
}
function writeLast(choice: LastChoice) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(choice));
  } catch {
    // storage unavailable (private mode) — just don't remember
  }
}

export default function Lessons() {
  const me = useQuery(api.lessons.me, {});
  if (me === undefined) return <p>Loading...</p>;
  if (me.status !== "teacher") {
    return (
      <div>
        <h1>Lessons</h1>
        {me.status === "not_teacher" && me.isAdmin ? (
          <p>
            Your admin account isn't linked to a teacher record. In <Link to="/admin/people">Admin → People</Link>, give
            yourself a record with role <strong>Teacher</strong> and this sign-in email, then come back.
          </p>
        ) : (
          <p>The lesson queue is for 25 Bridges teachers. If you teach a class, ask Bret to set your role to Teacher.</p>
        )}
      </div>
    );
  }
  return <TeacherLessons name={me.name} />;
}

function TeacherLessons({ name }: { name: string }) {
  const [tab, setTab] = useState<"queue" | "archive">("queue");
  const [toast, setToast] = useState<Toast | null>(null);
  const undo = useMutation(api.lessons.undo);
  const [toastError, setToastError] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 10000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function undoToast() {
    if (!toast) return;
    try {
      await undo({ logId: toast.logId });
      setToast(null);
    } catch (err) {
      setToastError(errorMessage(err, "Could not undo."));
    }
  }

  return (
    <div className="lessons">
      <div className="lessons-head">
        <h1>Lessons</h1>
        <span className="text-secondary">{name}</span>
      </div>
      <div className="lessons-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "queue"} onClick={() => setTab("queue")}>
          Next lesson
        </button>
        <button type="button" role="tab" aria-selected={tab === "archive"} onClick={() => setTab("archive")}>
          Archive
        </button>
      </div>

      {tab === "queue" ? (
        <Queue
          onLogged={(t) => {
            setToastError(null);
            setToast(t);
          }}
        />
      ) : (
        <Archive />
      )}

      {toast && (
        <div className="lessons-toast" role="status">
          <span>
            Logged: <strong>{toast.title}</strong>.
          </span>
          <button type="button" className="btn btn-sm btn-accent" onClick={undoToast}>
            Undo
          </button>
          <button type="button" className="lessons-toast-close" aria-label="Close" onClick={() => setToast(null)}>
            ×
          </button>
          {toastError && <span className="lessons-toast-error">{toastError}</span>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Queue: course → track → next lesson
// ---------------------------------------------------------------------

function Queue({ onLogged }: { onLogged: (t: Toast) => void }) {
  const courses = useQuery(api.lessons.listCourses, {});
  const [last] = useState(readLast);
  const [courseName, setCourseName] = useState<string | null>(null);
  const [trackId, setTrackId] = useState<Id<"lessonTracks"> | null>(last.trackId ?? null);

  // Default course: last used if still available, else English for Young Learners, else the first.
  const names = courses?.map((c) => c.courseName) ?? [];
  const course =
    courseName ??
    (last.courseName && names.includes(last.courseName)
      ? last.courseName
      : names.includes(PRIMARY_COURSE)
        ? PRIMARY_COURSE
        : (names[0] ?? null));

  const tracks = useQuery(api.lessons.listTracks, course ? { courseName: course } : "skip");
  const track = tracks?.find((t) => t._id === trackId) ?? null;

  function chooseCourse(name: string) {
    setCourseName(name);
    setTrackId(null);
    writeLast({ courseName: name });
  }
  function chooseTrack(id: Id<"lessonTracks">, inCourse: string) {
    setCourseName(inCourse);
    setTrackId(id);
    writeLast({ courseName: inCourse, trackId: id });
  }

  if (courses === undefined) return <p>Loading...</p>;
  if (courses.length === 0) return <p className="text-secondary">No lessons have been set up yet. Ask Bret.</p>;

  return (
    <>
      <h2 className="lessons-step">1. Course</h2>
      <div className="lessons-courses">
        {courses.map((c) => (
          <button
            key={c.courseName}
            type="button"
            className="lessons-course"
            aria-pressed={c.courseName === course}
            onClick={() => chooseCourse(c.courseName)}
          >
            {c.courseName}
            <span>{c.trackCount === 1 ? "1 level" : `${c.trackCount} levels`}</span>
          </button>
        ))}
      </div>

      <h2 className="lessons-step">2. Level</h2>
      {tracks === undefined ? (
        <p>Loading...</p>
      ) : (
        <div className="lessons-tracks">
          {tracks.map((t) => (
            <button
              key={t._id}
              type="button"
              className="lessons-track"
              aria-pressed={t._id === trackId}
              onClick={() => chooseTrack(t._id, course!)}
            >
              <span className="lessons-track-name">{t.name}</span>
              <span className="lessons-track-meta">
                <LevelBadge cefr={t.cefr} /> Engoo level {t.engooLevel} · {t.taughtCount} of {t.totalCount} taught
              </span>
            </button>
          ))}
        </div>
      )}

      {track && (
        <>
          <h2 className="lessons-step">3. Teach</h2>
          <TrackQueue trackId={track._id} onLogged={onLogged} onChooseTrack={chooseTrack} />
        </>
      )}
    </>
  );
}

function TrackQueue({
  trackId,
  onLogged,
  onChooseTrack,
}: {
  trackId: Id<"lessonTracks">;
  onLogged: (t: Toast) => void;
  onChooseTrack: (id: Id<"lessonTracks">, courseName: string) => void;
}) {
  const queue = useQuery(api.lessons.getQueue, { trackId });
  const teach = useMutation(api.lessons.teach);
  const [failed, setFailed] = useState<{ lesson: LessonRef; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function log(lesson: LessonRef) {
    setFailed(null);
    setBusy(true);
    try {
      const { logId } = await teach({ lessonId: lesson._id });
      onLogged({ logId, title: lesson.title });
    } catch (err) {
      setFailed({ lesson, message: errorMessage(err, "The lesson opened, but it wasn't logged.") });
    } finally {
      setBusy(false);
    }
  }

  // Open the tab synchronously inside the click, THEN log — so pop-up
  // blockers treat it as a user action.
  function teachThis(lesson: LessonRef) {
    window.open(lesson.engooUrl, "_blank", "noopener");
    void log(lesson);
  }

  if (queue === undefined) return <p>Loading...</p>;
  if (queue === null) return <p className="text-secondary">This track isn't available any more.</p>;

  const actions = (lesson: LessonRef) => (
    <div className="lessons-actions">
      <a className="btn btn-secondary" href={lesson.engooUrl} target="_blank" rel="noopener noreferrer">
        Preview
      </a>
      <button type="button" className="btn btn-brand" disabled={busy} onClick={() => teachThis(lesson)}>
        Teach this
      </button>
    </div>
  );

  return (
    <div>
      {failed && (
        <div className="lessons-banner lessons-banner-error" role="alert">
          {failed.message}{" "}
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => log(failed.lesson)}>
            Try again
          </button>
        </div>
      )}

      {queue.totalCount === 0 ? (
        <p className="text-secondary">No lessons in this track yet. Ask Bret.</p>
      ) : queue.remaining === 0 ? (
        <div className="lessons-banner">
          <p>
            <strong>You've taught every lesson in this track 🎉</strong>
          </p>
          {queue.sameLevel.length > 0 ? (
            <>
              <p>Other {CEFR_DISPLAY[queue.cefr]} tracks you could teach next:</p>
              <ul>
                {queue.sameLevel.map((t) => (
                  <li key={t._id}>
                    <button type="button" className="btn-link-plain" onClick={() => onChooseTrack(t._id, t.courseName)}>
                      {t.name}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>Ask Bret about the next track.</p>
          )}
        </div>
      ) : (
        queue.remaining <= RUNNING_LOW_AT && (
          <div className="lessons-banner">
            Only {queue.remaining} {queue.remaining === 1 ? "lesson" : "lessons"} left at this level. Ask Bret about the next
            track.
          </div>
        )
      )}

      {queue.sequenced && queue.next && (
        <>
          <div className="lessons-next">
            <span className="lessons-next-label">Next up · lesson {queue.next.position}</span>
            <h3>{queue.next.title}</h3>
            {actions(queue.next)}
          </div>
          {queue.upcoming.length > 0 && (
            <ol className="lessons-upcoming" aria-label="Coming after this">
              {queue.upcoming.map((l) => (
                <li key={l._id}>
                  <span>
                    {l.position}. {l.title}
                  </span>
                  <a href={l.engooUrl} target="_blank" rel="noopener noreferrer">
                    Preview
                  </a>
                </li>
              ))}
            </ol>
          )}
        </>
      )}

      {!queue.sequenced && queue.lessons.length > 0 && (
        <ul className="lessons-list">
          {queue.lessons.map((l) => (
            <li key={l._id} className="lessons-card">
              <span className="lessons-card-title">
                {l.position}. {l.title}
              </span>
              {actions(l)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Archive: the teacher's own logs, newest first
// ---------------------------------------------------------------------

function Archive() {
  const [courseName, setCourseName] = useState("");
  const [trackId, setTrackId] = useState("");
  const [limit, setLimit] = useState<number | undefined>(undefined);
  const data = useQuery(api.lessons.archive, {
    courseName: courseName || undefined,
    trackId: (trackId || undefined) as Id<"lessonTracks"> | undefined,
    limit,
  });
  const undo = useMutation(api.lessons.undo);
  const [error, setError] = useState<string | null>(null);

  async function undoLog(id: Id<"lessonLogs">) {
    setError(null);
    try {
      await undo({ logId: id });
    } catch (err) {
      setError(errorMessage(err, "Could not undo."));
    }
  }

  if (data === undefined) return <p>Loading...</p>;
  const courses = [...new Set(data.tracks.map((t) => t.courseName))].sort();

  return (
    <div>
      <div className="lessons-filters">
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
          {data.tracks
            .filter((t) => !courseName || t.courseName === courseName)
            .map((t) => (
              <option key={t._id} value={t._id}>
                {t.name}
              </option>
            ))}
        </select>
      </div>
      {error && <p className="text-error">{error}</p>}
      {data.rows.length === 0 ? (
        <p className="text-secondary">Nothing here yet. Lessons appear here when you press Teach this.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                <th>Track</th>
                <th>Lesson</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r._id}>
                  <td style={{ whiteSpace: "nowrap" }}>{formatLevelDate(r.taughtOn)}</td>
                  <td>
                    {r.trackName} {r.cefr && <LevelBadge cefr={r.cefr} />}
                    {!r.trackName.startsWith(r.courseName) && <div className="text-secondary">{r.courseName}</div>}
                  </td>
                  <td>{r.title}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {r.engooUrl && (
                      <a className="btn btn-secondary btn-sm" href={r.engooUrl} target="_blank" rel="noopener noreferrer">
                        Review
                      </a>
                    )}{" "}
                    {r.canUndo && (
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => undoLog(r._id)}>
                        Undo
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.hasMore && (
        <button
          type="button"
          className="btn btn-secondary"
          style={{ marginTop: "1rem" }}
          onClick={() => setLimit((limit ?? data.pageSize) + data.pageSize)}
        >
          Load more
        </button>
      )}
    </div>
  );
}
