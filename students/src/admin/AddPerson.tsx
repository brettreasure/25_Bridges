import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CEFR_LEVELS, CEFR_DISPLAY, type Cefr } from "../../convex/lib/cambridgeResults";
import LevelBadge from "../components/LevelBadge";

const ROLES = ["student", "teacher", "aide", "guest"] as const;

// /admin/people/new — also reached from /admin/levels' "can't find my name"
// queue as ?fromRequest=<id>: pre-fills the typed name, then attaches that
// request's level to the new person.
export default function AddPerson() {
  const [params] = useSearchParams();
  const fromRequest = params.get("fromRequest") as Id<"levelRequests"> | null;
  const request = useQuery(api.levels.getRequest, fromRequest ? { requestId: fromRequest } : "skip");
  const createPerson = useMutation(api.people.createPerson);
  const resolveRequest = useMutation(api.levels.resolveRequest);
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: "",
    nameBurmese: "",
    nickname: "",
    role: "student" as (typeof ROLES)[number],
    email: "",
    camp: "",
    town: "",
    region: "",
    country: "",
    birthdate: "",
    notes: "",
  });
  const [levelCefr, setLevelCefr] = useState<Cefr | "">("");
  const [levelDate, setLevelDate] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (request) setForm((f) => (f.name ? f : { ...f, name: request.typedName }));
  }, [request]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const id = await createPerson({
        name: form.name,
        nameBurmese: form.nameBurmese || undefined,
        nickname: form.nickname || undefined,
        role: form.role,
        email: form.email || undefined,
        camp: form.camp || undefined,
        town: form.town || undefined,
        region: form.region || undefined,
        country: form.country || undefined,
        birthdate: form.birthdate || undefined,
        notes: form.notes || undefined,
        initialLevel:
          !request && levelCefr
            ? { cefr: levelCefr, sourceTest: "teacher_assessment", testDate: levelDate }
            : undefined,
      });
      if (request && request.status === "pending") {
        await resolveRequest({ requestId: request._id, action: "create", personId: id });
      }
      navigate(`/admin/people/${id}`);
    } catch (err) {
      setError(err instanceof ConvexError && typeof err.data === "string" ? err.data : "Could not add person.");
      setSubmitting(false);
    }
  }

  const field = (labelText: string, key: keyof typeof form, type = "text") => (
    <div className="field">
      <label>{labelText}</label>
      <input
        className="input"
        type={type}
        style={{ width: "100%", maxWidth: 400 }}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <div>
      <p>
        <Link to="/admin/people" className="btn-link-plain">
          ← People
        </Link>
      </p>
      <h1>Add new person</h1>
      <p className="text-secondary" style={{ marginBottom: "1.25rem" }}>
        Added people are approved straight away.
      </p>

      {request && (
        <div className="card card-muted">
          From a "can't find my name" request: <strong>{request.typedName}</strong> chose{" "}
          <LevelBadge cefr={request.cefr} unverified /> {request.resultLabel}. That level will be added to the new
          person as a self-reported (unverified) entry.
          {request.status !== "pending" && <p className="text-error">This request has already been resolved.</p>}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="field">
          <label>Name</label>
          <input
            className="input"
            style={{ width: "100%", maxWidth: 400 }}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
        </div>
        {field("Name in Burmese", "nameBurmese")}
        {field("Nickname", "nickname")}

        <div className="field">
          <label>Role</label>
          <select
            className="input"
            style={{ width: "100%", maxWidth: 400 }}
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as (typeof ROLES)[number] })}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        {field("Email", "email", "email")}
        {field("Camp", "camp")}
        {field("Town", "town")}
        {field("Region", "region")}
        {field("Country", "country")}
        {field("Date of birth", "birthdate", "date")}

        <div className="field">
          <label>Admin notes</label>
          <textarea
            className="input"
            style={{ width: "100%", maxWidth: 400 }}
            rows={3}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </div>

        {!request && (
          <div style={{ display: "flex", gap: "0.75rem", alignItems: "flex-end" }}>
            <div className="field">
              <label>Initial level (optional)</label>
              <select
                className="input"
                value={levelCefr}
                onChange={(e) => setLevelCefr(e.target.value as Cefr | "")}
              >
                <option value="">None</option>
                {CEFR_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {CEFR_DISPLAY[l]} (teacher assessment)
                  </option>
                ))}
              </select>
            </div>
            {levelCefr && (
              <div className="field">
                <label>Assessed on</label>
                <input
                  className="input"
                  type="date"
                  value={levelDate}
                  onChange={(e) => setLevelDate(e.target.value)}
                  required
                />
              </div>
            )}
          </div>
        )}

        {error && <p className="text-error">{error}</p>}
        <button type="submit" className="btn btn-brand" disabled={submitting}>
          Add person
        </button>
      </form>
    </div>
  );
}
