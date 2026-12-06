import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { formatBytesString, formatRate } from "../../utils/formatters.js";

const COLUMNS = [
  { key: "name", label: "Process / App Name", numeric: false },
  { key: "pid", label: "PID", numeric: true },
  { key: "downBps", label: "Download", numeric: true },
  { key: "upBps", label: "Upload", numeric: true },
  { key: "totalBytes", label: "Total Data", numeric: true },
];

function compareProcesses(left, right, key) {
  if (key === "name") return left.name.localeCompare(right.name);
  return (left[key] || 0) - (right[key] || 0);
}

export function ProcessTable({ processes, processCount, icons }) {
  const [sort, setSort] = useState({ key: "downBps", direction: "desc" });
  const [expanded, setExpanded] = useState(() => new Set());

  const sorted = useMemo(() => {
    const rows = [...processes].sort((left, right) =>
      compareProcesses(left, right, sort.key),
    );
    return sort.direction === "desc" ? rows.reverse() : rows;
  }, [processes, sort]);

  const toggle = (id) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const changeSort = (key) => {
    setSort((previous) =>
      previous.key === key
        ? { key, direction: previous.direction === "desc" ? "asc" : "desc" }
        : { key, direction: key === "name" ? "asc" : "desc" },
    );
  };

  return (
    <section className="card table-card">
      <header className="table-card-header">
        <h2 className="table-title">
          Activity Monitor <span className="table-count">({processCount} total)</span>
        </h2>
      </header>

      <div className="table-scroll">
        <table className="process-table">
          <thead>
            <tr>
              {COLUMNS.map((column) => {
                const isSorted = sort.key === column.key;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={column.numeric ? "is-numeric" : ""}
                    aria-sort={
                      isSorted
                        ? sort.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    onClick={() => changeSort(column.key)}
                  >
                    <button
                      type="button"
                      className={`sort-button${column.numeric ? " is-numeric" : ""}`}
                    >
                      {column.label}
                      <span className={`sort-arrow${isSorted ? " is-active" : ""}`}>
                        {isSorted ? (sort.direction === "asc" ? "↑" : "↓") : ""}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((process) => (
              <ProcessRows
                key={process.id}
                process={process}
                icons={icons}
                expanded={expanded.has(process.id)}
                onToggle={toggle}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ProcessRows({ process, icons, expanded, onToggle }) {
  return (
    <>
      <ProcessRow
        process={process}
        icons={icons}
        expanded={expanded}
        onToggle={onToggle}
      />
      {expanded &&
        process.subprocesses.map((child) => (
          <ProcessRow key={child.id} process={child} icons={icons} subprocess />
        ))}
    </>
  );
}

function ProcessIcon({ process, icons }) {
  const icon = process.iconKey ? icons?.[process.iconKey] : null;
  if (icon) {
    return (
      <img
        className="proc-icon"
        src={icon}
        alt=""
        width="26"
        height="26"
        draggable="false"
      />
    );
  }

  return (
    <span
      className="proc-icon proc-icon-fallback"
      style={{ color: process.tint }}
      aria-hidden="true"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="M3 9h18" />
        <path d="M7 6.5h.01M10 6.5h.01" />
      </svg>
    </span>
  );
}

function ProcessRow({ process, icons, subprocess = false, expanded = false, onToggle }) {
  const hasChildren = process.subprocesses && process.subprocesses.length > 0;

  return (
    <tr className={subprocess ? "is-subprocess" : ""}>
      <td>
        <div className={`proc-cell${subprocess ? " is-child" : ""}`}>
          {subprocess ? (
            <span className="tree-connector" aria-hidden="true"></span>
          ) : (
            <button
              type="button"
              className={`proc-toggle${expanded ? " is-expanded" : ""}`}
              onClick={() => onToggle(process.id)}
              aria-expanded={expanded}
              aria-label={`${expanded ? "Collapse" : "Expand"} ${process.name}`}
              disabled={!hasChildren}
            >
              {hasChildren ? (
                <ChevronRight size={14} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <span className="toggle-spacer"></span>
              )}
            </button>
          )}
          <ProcessIcon process={process} icons={icons} />
          <span className="proc-name">{process.name}</span>
        </div>
      </td>
      <td className="is-numeric tabular-nums">{process.pid}</td>
      <td className="is-numeric tabular-nums">
        <span className="rate-prefix">Dn:</span>
        <span className="rate-down">{formatRate(process.downBps)}</span>
      </td>
      <td className="is-numeric tabular-nums">
        <span className="rate-prefix">Up:</span>
        <span className="rate-up">{formatRate(process.upBps)}</span>
      </td>
      <td className="is-numeric tabular-nums">
        {formatBytesString(process.totalBytes)}
      </td>
    </tr>
  );
}
