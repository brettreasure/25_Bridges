import { useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { formatAge, ageInDays } from "../lib/age";
import { scoreToLevel } from "../lib/duolingo";
import { CEFR_LEVELS, CEFR_DISPLAY, type Cefr } from "../../convex/lib/cambridgeResults";
import LevelBadge from "../components/LevelBadge";

const ROLES = ["student", "teacher", "aide", "guest"] as const;
const STATUSES = ["pending", "approved", "rejected"] as const;

const SORT_KEYS = ["name", "role", "status", "camp", "age", "level", "duoLevel"] as const;
type SortKey = (typeof SORT_KEYS)[number];

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "role", label: "Role" },
  { key: "status", label: "Status" },
  { key: "camp", label: "Camp" },
  { key: "age", label: "Age" },
  { key: "level", label: "Level" },
  { key: "duoLevel", label: "Duo Level" },
];

export default function People() {
  const [role, setRole] = useState<(typeof ROLES)[number] | "">("");
  const [approvalStatus, setApprovalStatus] = useState<(typeof STATUSES)[number] | "">("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  // Empty = no level filter. "none" = people with no level yet.
  const [levelFilter, setLevelFilter] = useState<Set<Cefr | "none">>(new Set());

  const people = useQuery(api.people.listAll, {
    role: role || undefined,
    approvalStatus: approvalStatus || undefined,
  });
  const latestDuolingo = useQuery(api.duolingo.latestForAll, {});
  const latestLevels = useQuery(api.levels.latestForAll, {});

  function toggleLevel(level: Cefr | "none") {
    setLevelFilter((prev) => {
      const next = new Set(prev);
      if (next.has(level)) next.delete(level);
      else next.add(level);
      return next;
    });
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 1 ? -1 : 1));
    } else {
      setSortKey(key);
      setSortDir(1);
    }
  }

  function sortValue(person: NonNullable<typeof people>[number]): string | number | null {
    switch (sortKey) {
      case "name":
        return person.name.toLowerCase();
      case "role":
        return person.role;
      case "status":
        return person.approvalStatus;
      case "camp":
        return person.camp?.toLowerCase() ?? null;
      case "age":
        return ageInDays(person.birthdate);
      case "level":
        return person.currentLevel ? CEFR_LEVELS.indexOf(person.currentLevel) : null;
      case "duoLevel":
        return latestDuolingo?.[person._id]?.score ?? null;
    }
  }

  const filtered = people?.filter(
    (p) => levelFilter.size === 0 || levelFilter.has(p.currentLevel ?? "none")
  );

  const sorted = filtered
    ? [...filtered].sort((a, b) => {
        const av = sortValue(a);
        const bv = sortValue(b);
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        if (av < bv) return -1 * sortDir;
        if (av > bv) return 1 * sortDir;
        return 0;
      })
    : undefined;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h1>People</h1>
        <Link to="/admin/people/new" className="btn btn-brand">
          Add new
        </Link>
      </div>
      <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1rem" }}>
        <select className="input" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select
          className="input"
          value={approvalStatus}
          onChange={(e) => setApprovalStatus(e.target.value as typeof approvalStatus)}
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div className="level-filter">
        <span className="text-secondary">Level:</span>
        {[...CEFR_LEVELS, "none" as const].map((level) => (
          <label key={level}>
            <input type="checkbox" checked={levelFilter.has(level)} onChange={() => toggleLevel(level)} />
            {level === "none" ? "No level" : CEFR_DISPLAY[level]}
          </label>
        ))}
      </div>

      {people === undefined && <p>Loading...</p>}
      {sorted && sorted.length === 0 && <p className="text-secondary">No people match those filters.</p>}

      <table className="tbl">
        <thead>
          <tr>
            {COLUMNS.map((col) => (
              <th key={col.key} onClick={() => toggleSort(col.key)} style={{ cursor: "pointer", userSelect: "none" }}>
                {col.label}
                {sortKey === col.key ? (sortDir === 1 ? " ▲" : " ▼") : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted?.map((person) => {
            const duo = latestDuolingo?.[person._id];
            return (
              <tr key={person._id}>
                <td>
                  <Link to={`/admin/people/${person._id}`} className="btn-link-plain">
                    {person.name}
                  </Link>
                </td>
                <td>{person.role}</td>
                <td>{person.approvalStatus}</td>
                <td>{person.camp ?? ""}</td>
                <td>{formatAge(person.birthdate) ?? ""}</td>
                <td>
                  {person.currentLevel ? (
                    <LevelBadge
                      cefr={person.currentLevel}
                      unverified={latestLevels?.[person._id]?.verified === false}
                    />
                  ) : (
                    "—"
                  )}
                </td>
                <td>{duo ? `${scoreToLevel(duo.score)} (${duo.score})` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
