"use client";
import Link from "next/link";
import { useState } from "react";
import { Alert, Badge, Button, Card, Dialog, EmptyState, ErrorState, inputClass, LinkButton, PageHeader, Spinner } from "@/components/ui";
import { api } from "@/lib/client/api";
import { formatDate, plural, shortList } from "@/lib/client/format";
import { useResource } from "@/lib/client/use-resource";
import { DIFFICULTY_LABEL } from "@/lib/constants";
import type { ExamSummary } from "@/lib/types";

export default function HistoryPage() {
  const { data, error, reload } = useResource<ExamSummary[]>("/api/exams");
  const [subject, setSubject] = useState("");
  const [query, setQuery] = useState("");
  const [doomed, setDoomed] = useState<ExamSummary | null>(null);
  const [failure, setFailure] = useState("");

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Spinner label="Loading history" />;
  const header = <PageHeader title="Examination History" subtitle="Every examination is saved. Open one to see its full marksheet." action={<LinkButton href="/create">Create Examination</LinkButton>} />;
  if (!data.length) {
    return (
      <>
        {header}
        <EmptyState title="No examinations yet" action={<LinkButton href="/create">Create your first examination</LinkButton>}>
          Completed examinations will appear here.
        </EmptyState>
      </>
    );
  }

  const subjects = [...new Set(data.map((e) => e.subject))].sort();
  const needle = query.trim().toLowerCase();
  const rows = data.filter(
    (e) =>
      (!subject || e.subject === subject) &&
      (!needle || [e.subject, e.details ?? "", e.sourceName ?? "", ...e.units, ...e.topics, formatDate(e.createdAt)].join(" ").toLowerCase().includes(needle)),
  );

  async function remove() {
    if (!doomed) return;
    try {
      await api(`/api/exams/${doomed.id}`, { method: "DELETE" });
      setFailure("");
      reload();
    } catch (e) {
      setFailure((e as Error).message);
    }
    setDoomed(null);
  }

  return (
    <>
      {header}
      <div className="mb-4 grid gap-3 sm:grid-cols-[16rem_1fr]">
        <select aria-label="Filter by subject" className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="">All subjects</option>
          {subjects.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input type="search" aria-label="Search examinations" placeholder="Search by university, topic, source or date" className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {failure && <div className="mb-3"><Alert tone="error">{failure}</Alert></div>}
      {!rows.length && <Card><p className="text-sm text-slate-600">No examination matches this filter.</p></Card>}
      <ul className="space-y-3">
        {rows.map((e) => (
          <li key={e.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold text-slate-900">{e.subject}</h2>
                  {e.demo && <Badge tone="amber">Demo</Badge>}
                  <Badge tone={e.mode === "source" ? "indigo" : "slate"}>{e.mode === "source" ? "Source-restricted" : e.demo ? "Sample questions" : "General knowledge"}</Badge>
                  {e.status !== "completed" && <Badge tone="amber">{e.status === "ready" ? "Not started" : e.status === "in_progress" ? "In progress" : "Awaiting evaluation"}</Badge>}
                </div>
                {e.details && <p className="mt-1 text-sm break-words text-slate-600">{e.details}</p>}
                <p className="mt-1 text-sm text-slate-600" title={e.units.join(", ")}>{shortList(e.units.map((u) => u.split(":")[0]!), 5)}</p>
                <p className="text-sm text-slate-600" title={e.topics.join(", ")}>{shortList(e.topics, 3)}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatDate(e.createdAt)} · {plural(e.questionCount, "question")} · {DIFFICULTY_LABEL[e.difficulty]} ·{" "}
                  {e.durationMinutes ? `${e.durationMinutes} min limit` : "Untimed"}
                  {e.timeTakenMinutes ? ` · taken ${e.timeTakenMinutes} min` : ""}
                  {e.sourceName ? <span className="break-all">{` · ${e.sourceName}`}</span> : ""}
                </p>
              </div>
              {e.status === "completed" && (
                <div className="text-right">
                  <p className="text-2xl font-semibold tabular-nums">{e.percentage}%</p>
                  <p className="text-xs text-slate-500">{e.marksObtained} / {e.maxMarks} marks</p>
                </div>
              )}
            </div>
            <div className="mt-3 flex gap-2">
              <Link href={e.status === "completed" ? `/results/${e.id}` : `/exam/${e.id}`} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50">
                {e.status === "completed" ? "View marksheet" : "Continue"}
              </Link>
              <Button variant="danger" small onClick={() => setDoomed(e)}>Delete</Button>
            </div>
          </li>
        ))}
      </ul>
      <Dialog open={!!doomed} onClose={() => setDoomed(null)} title="Delete this examination?" actions={<><Button variant="secondary" onClick={() => setDoomed(null)}>Cancel</Button><Button variant="danger" onClick={remove}>Delete permanently</Button></>}>
        The questions, your answers and the marksheet will be removed, and your analytics will change. This cannot be undone.
      </Dialog>
    </>
  );
}
