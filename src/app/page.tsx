"use client";
import Link from "next/link";
import { PerformanceList, ScoreChart } from "@/components/charts";
import { Badge, Card, EmptyState, ErrorState, LevelBadge, LinkButton, PageHeader, Spinner, Stat } from "@/components/ui";
import { formatDate, plural } from "@/lib/client/format";
import type { InsightsResponse } from "@/lib/client/types";
import { useResource } from "@/lib/client/use-resource";

export default function DashboardPage() {
  const { data, error, reload } = useResource<InsightsResponse>("/api/insights");
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Spinner label="Loading your dashboard" />;

  const { insights, exams, profile } = data;
  const open = exams.filter((e) => e.status !== "completed");
  const recent = exams.filter((e) => e.status === "completed" && (insights.includesDemo || !e.demo)).slice(0, 5);
  const name = profile.name.split(" ")[0];
  const create = <LinkButton href="/create" className="px-5">+ Create Examination</LinkButton>;

  const unfinished = open.length > 0 && (
    <Card title="Unfinished examinations" className="mb-6">
      <ul className="divide-y divide-slate-100">
        {open.slice(0, 4).map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="text-sm">
              <p className="font-medium">{e.subject}</p>
              <p className="text-xs text-slate-500">{plural(e.questionCount, "question")} · created {formatDate(e.createdAt)}</p>
            </div>
            <LinkButton href={`/exam/${e.id}`} variant="secondary" small>
              {e.status === "ready" ? "Begin" : e.status === "in_progress" ? "Resume" : "Get result"}
            </LinkButton>
          </li>
        ))}
      </ul>
    </Card>
  );

  if (insights.totalExams === 0) {
    return (
      <>
        <PageHeader title={name ? `Welcome, ${name}` : "Welcome to ExamPilot AI"} subtitle="Test your mastery, one question at a time." />
        {unfinished}
        <EmptyState title="Take your first examination" action={create}>
          <ol className="mt-3 space-y-1 text-left">
            <li>1. Describe your course, subject and topics in your own words.</li>
            <li>2. Attach your books or notes, or use general AI knowledge.</li>
            <li>3. Answer one question at a time, without hints.</li>
            <li>4. Get a marksheet, your weak areas and a revision plan.</li>
          </ol>
        </EmptyState>
        {insights.excludedDemo > 0 && <p className="mt-3 text-center text-xs text-slate-500">{plural(insights.excludedDemo, "demo attempt")} not counted here. You can open them in History.</p>}
      </>
    );
  }

  return (
    <>
      <PageHeader title={name ? `Welcome back, ${name}` : "Welcome back"} subtitle={[profile.university, profile.course, profile.semester].filter(Boolean).join(" · ") || "Test your mastery, one question at a time."} action={create} />
      {insights.includesDemo && <p className="mb-3"><Badge tone="amber">Includes demo data</Badge></p>}
      {unfinished}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Examinations attempted" value={insights.totalExams} note={insights.excludedDemo ? `${plural(insights.excludedDemo, "demo attempt")} not counted` : undefined} />
        <Stat label="Average score" value={`${insights.averageScore}%`} />
        <Stat label="Highest score" value={`${insights.highestScore}%`} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Score progression">
          <ScoreChart points={insights.progression} />
        </Card>
        <Card title="Subject-wise performance">
          <PerformanceList items={insights.subjects} />
        </Card>
        <Card title="Recent attempts" action={<Link href="/history" className="text-sm text-indigo-700">View all</Link>}>
          <ul className="divide-y divide-slate-100">
            {recent.map((e) => (
              <li key={e.id}>
                <Link href={`/results/${e.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-indigo-700">
                  <span className="min-w-0 text-sm">
                    <span className="block font-medium">{e.subject}</span>
                    <span className="block text-xs text-slate-500">{formatDate(e.createdAt)} · {plural(e.questionCount, "question")}{e.demo ? " · demo" : ""}</span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums">{e.percentage}%</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Weak concepts">
          {insights.weakConcepts.length ? (
            <ul className="space-y-2">
              {insights.weakConcepts.slice(0, 6).map((c) => (
                <li key={`${c.subject}-${c.topic}-${c.concept}`} className="text-sm">
                  <p className="font-medium">{c.concept}</p>
                  <p className="text-xs text-slate-500">{c.subject} · {c.topic}{c.count > 1 ? ` · seen ${c.count} times` : ""}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">No weak concepts found so far.</p>
          )}
        </Card>
        <Card title="Recommended revision" className="lg:col-span-2" action={<Link href="/revision" className="text-sm text-indigo-700">Open revision plan</Link>}>
          {insights.revision.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {insights.revision.slice(0, 4).map((r) => (
                <li key={`${r.subjectId}-${r.topicId}`} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium">{r.topic}</p>
                    <LevelBadge level={r.level} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{r.subject} · {r.percentage}%</p>
                  <p className="mt-2 text-sm text-slate-600">{r.practice}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">Every examined topic is at 75% or above. Try a harder examination or a new unit.</p>
          )}
        </Card>
      </div>
    </>
  );
}
