"use client";
import Link from "next/link";
import { PerformanceList, ScoreChart } from "@/components/charts";
import { Badge, Card, EmptyState, ErrorState, LinkButton, PageHeader, Spinner, Stat } from "@/components/ui";
import { formatDate, plural } from "@/lib/client/format";
import type { InsightsResponse } from "@/lib/client/types";
import { useResource } from "@/lib/client/use-resource";

const signed = (n: number) => `${n > 0 ? "+" : ""}${n} pts`;

export default function AnalyticsPage() {
  const { data, error, reload } = useResource<InsightsResponse>("/api/insights");
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Spinner label="Calculating your analytics" />;
  const { insights: i, exams } = data;
  const header = <PageHeader title="Performance Analytics" subtitle="Calculated only from your completed examinations." />;
  if (!i.totalExams) {
    return (
      <>
        {header}
        <EmptyState title="Not enough data yet" action={<LinkButton href="/create">Create Examination</LinkButton>}>
          Complete an examination to see your scores, strengths and weak topics.
          {i.excludedDemo > 0 && ` ${plural(i.excludedDemo, "demo attempt")} not counted.`}
        </EmptyState>
      </>
    );
  }
  const history = exams.filter((e) => e.status === "completed" && (i.includesDemo || !e.demo));

  return (
    <>
      {header}
      {i.includesDemo && <p className="mb-3"><Badge tone="amber">Includes demo data</Badge></p>}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Overall average" value={`${i.averageScore}%`} />
        <Stat label="Highest score" value={`${i.highestScore}%`} />
        <Stat label="Examinations" value={i.totalExams} />
        <Stat
          label="Improvement trend"
          value={i.trend ? signed(i.trend.change) : "—"}
          note={i.trend ? `Last ${plural(i.trend.window, "exam")} ${i.trend.recent}% vs previous ${i.trend.previous}%` : "Needs at least two examinations"}
        />
      </div>
      <div className="grid grid-cols-1 gap-6">
        <Card title="Score progression"><ScoreChart points={i.progression} /></Card>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title="Subject-wise performance">
            <PerformanceList items={i.subjects} />
            <ul className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
              {i.subjects.map((s) => <li key={s.key}>{s.subject}: {s.change === null ? "one attempt so far" : `${signed(s.change)} since the previous attempt`}</li>)}
            </ul>
          </Card>
          <Card title="Unit-wise performance"><PerformanceList items={i.units} showSubject /></Card>
          <Card title="Strong topics">
            {i.strongTopics.length ? (
              <ul className="space-y-2 text-sm">{i.strongTopics.slice(0, 8).map((t) => <li key={t.key} className="flex justify-between gap-3"><span>{t.label}<span className="block text-xs text-slate-500">{t.subject}</span></span><Badge tone="green">{t.mastery}%</Badge></li>)}</ul>
            ) : <p className="text-sm text-slate-600">No topic has reached 75% yet.</p>}
          </Card>
          <Card title="Weak topics" action={<Link href="/revision" className="text-sm text-indigo-700">Revise</Link>}>
            {i.weakTopics.length ? (
              <ul className="space-y-2 text-sm">{i.weakTopics.slice(0, 8).map((t) => <li key={t.key} className="flex justify-between gap-3"><span>{t.label}<span className="block text-xs text-slate-500">{t.subject}</span></span><Badge tone={t.level === "weak" ? "red" : "amber"}>{t.mastery}%</Badge></li>)}</ul>
            ) : <p className="text-sm text-slate-600">No topic is below 75%.</p>}
          </Card>
        </div>
        <Card title="Topic-wise performance">
          <p className="mb-2 text-xs text-slate-500">Score weights recent attempts more heavily. Change compares your last two attempts on the topic.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-xs text-slate-500"><tr><th className="py-2 pr-3 font-medium">Topic</th><th className="pr-3 font-medium">Subject</th><th className="pr-3 text-right font-medium">Questions</th><th className="pr-3 text-right font-medium">Score</th><th className="text-right font-medium">Change</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {i.topics.map((t) => <tr key={t.key}><td className="py-2 pr-3">{t.label}</td><td className="pr-3 text-slate-600">{t.subject}</td><td className="pr-3 text-right tabular-nums">{t.questions}</td><td className="pr-3 text-right font-medium tabular-nums">{t.mastery}%</td><td className="text-right tabular-nums">{t.change === null ? "—" : signed(t.change)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Examination history" action={<Link href="/history" className="text-sm text-indigo-700">Full history</Link>}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] text-left text-sm">
              <thead className="text-xs text-slate-500"><tr><th className="py-2 pr-3 font-medium">Date</th><th className="pr-3 font-medium">Subject</th><th className="pr-3 text-right font-medium">Marks</th><th className="text-right font-medium">Score</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {history.slice(0, 15).map((e) => <tr key={e.id}><td className="py-2 pr-3 whitespace-nowrap">{formatDate(e.createdAt)}</td><td className="pr-3"><Link className="text-indigo-700" href={`/results/${e.id}`}>{e.subject}</Link></td><td className="pr-3 text-right tabular-nums">{e.marksObtained}/{e.maxMarks}</td><td className="text-right font-medium tabular-nums">{e.percentage}%</td></tr>)}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
