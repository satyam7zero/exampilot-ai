"use client";
import { useState } from "react";
import { Badge, Card, EmptyState, ErrorState, inputClass, LevelBadge, LinkButton, PageHeader, Spinner } from "@/components/ui";
import type { InsightsResponse } from "@/lib/client/types";
import { useResource } from "@/lib/client/use-resource";

export default function RevisionPage() {
  const { data, error, reload } = useResource<InsightsResponse>("/api/insights");
  const [units, setUnits] = useState<Record<string, string>>({});
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Spinner label="Preparing your revision plan" />;
  const { insights } = data;
  const header = <PageHeader title="Revision Recommendations" subtitle="Built from the marks you lost in completed examinations." />;
  if (!insights.totalExams) {
    return (
      <>
        {header}
        <EmptyState title="No recommendations yet" action={<LinkButton href="/create">Create Examination</LinkButton>}>
          Recommendations appear after you complete an examination. They are based only on your own results.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {header}
      {insights.includesDemo && <p className="mb-3"><Badge tone="amber">Includes demo data</Badge></p>}
      <div className="space-y-6">
        {insights.subjects.map((subject) => {
          const items = insights.revision.filter((r) => r.subjectId === subject.subjectId);
          // Units are those of the topics already examined, whatever the university calls them.
          const studied = insights.topics.filter((t) => t.subjectId === subject.subjectId);
          const options = [...new Map(studied.map((t) => [t.unitId, { id: t.unitId, name: t.unit }])).values()];
          const unit = units[subject.subjectId] ?? items[0]?.unitId ?? options[0]?.id;
          const base = `/create?subject=${encodeURIComponent(subject.subjectId)}`;
          const lostMarks = studied.some((t) => t.marks < t.maxMarks);
          return (
            <Card key={subject.key} title={subject.subject} action={<span className="text-sm text-slate-600">{subject.percentage}% overall</span>}>
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3">
                <span className="mr-1 text-sm font-medium">New examination:</span>
                {items.length > 0 && <LinkButton small href={`${base}&focus=weak`}>Weak topics only</LinkButton>}
                {lostMarks && <LinkButton small variant="secondary" href={`${base}&focus=incorrect`}>Previously incorrect concepts</LinkButton>}
                <LinkButton small variant="secondary" href={`${base}&focus=all`}>All studied topics</LinkButton>
                {options.length > 1 && (
                  <span className="flex w-full items-center gap-2 sm:w-auto">
                    <select aria-label={`Unit of ${subject.subject}`} className={`${inputClass} min-w-0 sm:w-56`} value={unit} onChange={(e) => setUnits({ ...units, [subject.subjectId]: e.target.value })}>
                      {options.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                    <LinkButton small variant="secondary" href={`${base}&unit=${encodeURIComponent(unit ?? "")}`}>Selected unit</LinkButton>
                  </span>
                )}
              </div>
              {items.length ? (
                <ul className="space-y-3">
                  {items.map((r) => (
                    <li key={r.topicId} className="rounded-lg border border-slate-200 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="font-medium text-slate-900">{r.topic}</h3>
                          <p className="text-xs text-slate-500">{r.subject} · {r.unit}</p>
                        </div>
                        <div className="flex items-center gap-2"><LevelBadge level={r.level} /><span className="text-sm font-semibold tabular-nums">{r.percentage}%</span></div>
                      </div>
                      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
                        <dt className="text-slate-500">Why revise</dt><dd>{r.reason}</dd>
                        <dt className="text-slate-500">Knowledge gap</dt><dd>{r.concepts.length ? r.concepts.join("; ") : r.gap}</dd>
                        <dt className="text-slate-500">Practice action</dt><dd>{r.practice}</dd>
                      </dl>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <LinkButton small variant="secondary" href={`${base}&topic=${encodeURIComponent(r.topicId)}&focus=weak`}>Practise this topic</LinkButton>
                        <LinkButton small variant="ghost" href={`/results/${r.lastExamId}`}>See last marksheet</LinkButton>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-slate-600">All examined topics in this subject are at 75% or above.</p>}
            </Card>
          );
        })}
      </div>
    </>
  );
}
