import { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  History as HistoryIcon,
  RotateCcw,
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
import {
  applicationLabel,
  filterResolutionEntries,
  formatResolutionDate,
  sortResolutionEntries,
} from "../../state/resolutionHistory.js";

/**
 * Persisted Data Saver resolution history. Every row is an issue the user
 * marked as resolved; the page never rebuilds a record the native store did
 * not return.
 */
export function ResolutionHistoryPage({
  entries = [],
  onBack,
  onReopen,
}) {
  const [query, setQuery] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState("");

  const ordered = useMemo(() => sortResolutionEntries(entries), [entries]);
  const visible = useMemo(
    () => filterResolutionEntries(ordered, query),
    [ordered, query],
  );

  const reopen = async (entry) => {
    if (!entry || busyKey) return;
    setBusyKey(entry.key);
    setError("");
    try {
      await onReopen?.(entry.key);
    } catch (reopenError) {
      setError(reopenError?.message || "The issue could not be reopened.");
    } finally {
      setBusyKey("");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
          Back to Data Saver
        </Button>
      </div>

      {error ? (
        <p className="notice-error" role="alert">
          {error}
        </p>
      ) : null}

      <Card className="gap-0 overflow-hidden rounded-xl py-0 shadow-sm">
        <CardHeader className="gap-1 px-5 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <HistoryIcon size={16} strokeWidth={1.9} aria-hidden="true" />
              Resolution history
            </CardTitle>
            <span className="rounded-full border px-2 py-0.5 text-[0.68rem] font-medium text-muted-foreground">
              {entries.length} completed
            </span>
          </div>
          <CardDescription className="text-xs">
            Issues you marked as resolved, newest first. Reopening an issue removes it
            from this history.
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
              placeholder="Search applications or issues…"
              aria-label="Search resolution history"
              className="h-8 bg-background pl-8 text-xs"
            />
          </div>
        </div>

        <CardContent className="px-0 pb-2">
          {visible.length === 0 ? (
            <Empty className="border-0 px-5 py-8 md:px-5 md:py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CheckCircle2 aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle className="text-sm">
                  {entries.length === 0
                    ? "No completed issues yet"
                    : "No issues match this search"}
                </EmptyTitle>
                <EmptyDescription className="text-xs">
                  {entries.length === 0
                    ? "Issues you mark as resolved will appear here."
                    : "Try another application name, domain, or issue title."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="h-9 px-5 text-[0.65rem] font-medium tracking-wide uppercase">
                      Application
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">
                      Issue
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">
                      Domain
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">
                      Resolved
                    </TableHead>
                    <TableHead className="h-9 px-5 text-right text-[0.65rem] font-medium tracking-wide uppercase">
                      Action
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((entry) => {
                    const app = applicationLabel(entry.executable);
                    const resolved = formatResolutionDate(entry.resolvedAt);
                    return (
                      <TableRow key={entry.key} className="hover:bg-muted/20">
                        <TableCell className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <span
                              className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--status-active-bg)] text-[var(--status-active)]"
                              aria-hidden="true"
                            >
                              <CheckCircle2 size={16} strokeWidth={1.9} />
                            </span>
                            <span className="min-w-0">
                              <strong className="block truncate text-xs font-semibold">
                                {app}
                              </strong>
                              {entry.executable && entry.executable !== app ? (
                                <span className="block truncate text-[0.68rem] text-muted-foreground">
                                  {entry.executable}
                                </span>
                              ) : null}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <span className="block text-xs font-medium">{entry.title}</span>
                          {entry.detail ? (
                            <span className="mt-0.5 block max-w-[22rem] truncate text-[0.68rem] text-muted-foreground">
                              {entry.detail}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                          {entry.domain || "—"}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs tabular-nums text-muted-foreground">
                          {resolved || "—"}
                        </TableCell>
                        <TableCell className="px-5 py-3 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busyKey === entry.key}
                            onClick={() => reopen(entry)}
                          >
                            <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
                            {busyKey === entry.key ? "Reopening…" : "Reopen"}
                          </Button>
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
