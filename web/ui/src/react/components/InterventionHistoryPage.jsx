import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ChevronLeft,
  Search,
} from "lucide-react";
import { Button } from "./ui/button.jsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card.jsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./ui/empty.jsx";
import { Input } from "./ui/input.jsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table.jsx";

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function applicationLabel(value) {
  const clean = text(value);
  if (!clean) return "Unknown application";
  const parts = clean.split(/[\\/]/);
  return parts.at(-1) || clean;
}

function formatTimestamp(timestamp) {
  const raw = text(timestamp);
  if (!raw) return "Current";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function actionLabel(action) {
  const labels = {
    throttle: "Throttled",
    block: "Blocked",
    allow: "Allowed",
    notify: "Advisory",
    ask: "Asked",
    schedule: "Scheduled",
    no_action: "Observed",
  };
  return labels[text(action)] || "Recorded";
}

function outcome(decision) {
  const status = text(decision?.enforcement?.status);
  if (status === "failed") return { label: "Failed", tone: "text-[var(--status-danger)]" };
  if (status === "partial") return { label: "Partial", tone: "text-[var(--status-warning)]" };
  if (text(decision?.action) === "throttle") return { label: "Throttled", tone: "text-[var(--status-warning)]" };
  if (text(decision?.action) === "allow") return { label: "Allowed", tone: "text-[var(--status-active)]" };
  if (status === "applied") return { label: "Applied", tone: "text-[var(--status-active)]" };
  return { label: actionLabel(decision?.action), tone: "text-muted-foreground" };
}

export function InterventionHistoryPage({
  decisions = [],
  notices = [],
  evidenceByKey = {},
  onBack,
  onOpen,
}) {
  const [query, setQuery] = useState("");

  const rows = useMemo(() => {
    const ordered = Array.isArray(decisions) ? [...decisions] : [];
    const decisionNoticeKeys = new Set(
      ordered.map((decision) => text(decision?.noticeKey)).filter(Boolean),
    );

    for (const notice of notices) {
      const key = text(notice?.key);
      if (!key || decisionNoticeKeys.has(key)) continue;
      const evidence = evidenceByKey?.[key] ?? {};
      ordered.unshift({
        key,
        noticeKey: key,
        timestamp: "",
        executable: text(evidence.executable) || text(notice.identityId),
        domain: text(evidence.domain),
        action: "notify",
        reason: text(notice.message) || text(notice.title),
        enforcement: { status: "" },
      });
    }

    return ordered;
  }, [decisions, evidenceByKey, notices]);

  const visible = useMemo(() => {
    const needle = text(query).toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      [
        row.executable,
        row.domain,
        row.reason,
        row.activityCategory,
        actionLabel(row.action),
      ].some((value) => text(value).toLowerCase().includes(needle)),
    );
  }, [query, rows]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
          Back to Data Saver
        </Button>
      </div>

      <Card className="gap-0 overflow-hidden rounded-xl py-0 shadow-sm">
        <CardHeader className="gap-1 px-5 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity size={16} strokeWidth={1.9} aria-hidden="true" />
              Intervention history
            </CardTitle>
            <span className="rounded-full border px-2 py-0.5 text-[0.68rem] font-medium text-muted-foreground">
              {rows.length} recorded
            </span>
          </div>
          <CardDescription className="text-xs">
            Interventions and notices from Data Saver, newest first.
          </CardDescription>
        </CardHeader>

        <div className="flex items-center justify-between gap-2 border-y bg-muted/20 px-5 py-2.5">
          <div className="relative w-full sm:w-72">
            <Search
              size={14}
              strokeWidth={1.9}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search applications or notices..."
              aria-label="Search intervention history"
              className="h-8 bg-background pl-8 text-xs"
            />
          </div>
        </div>

        <CardContent className="px-0 pb-2">
          {visible.length === 0 ? (
            <Empty className="border-0 px-5 py-8 md:px-5 md:py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <AlertTriangle aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle className="text-sm">
                  {rows.length === 0 ? "No interventions or notices yet" : "No entries match this search"}
                </EmptyTitle>
                <EmptyDescription className="text-xs">
                  {rows.length === 0
                    ? "Data Saver decisions and notices will appear here."
                    : "Try another application, domain, or notice."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="h-9 px-5 text-[0.65rem] font-medium tracking-wide uppercase">Application</TableHead>
                    <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">Intervention</TableHead>
                    <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">Domain</TableHead>
                    <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">Recorded</TableHead>
                    <TableHead className="h-9 px-5 text-right text-[0.65rem] font-medium tracking-wide uppercase">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((row) => {
                    const app = applicationLabel(row.executable);
                    const state = outcome(row);
                    return (
                      <TableRow key={row.key} className="hover:bg-muted/20">
                        <TableCell className="px-5 py-3">
                          <strong className="block max-w-48 truncate text-xs font-semibold">{app}</strong>
                          {row.executable && row.executable !== app ? (
                            <span className="block max-w-48 truncate text-[0.68rem] text-muted-foreground">{row.executable}</span>
                          ) : null}
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <span className="block text-xs font-medium">{actionLabel(row.action)}</span>
                          {row.reason ? (
                            <span className="mt-0.5 block max-w-[22rem] truncate text-[0.68rem] text-muted-foreground">{row.reason}</span>
                          ) : null}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                          {row.domain || "—"}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs tabular-nums text-muted-foreground">
                          {formatTimestamp(row.timestamp)}
                        </TableCell>
                        <TableCell className="px-5 py-3 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <span className={`text-[0.68rem] font-medium ${state.tone}`}>{state.label}</span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onOpen?.(text(row.noticeKey) || text(row.key))}
                            >
                              Open
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
