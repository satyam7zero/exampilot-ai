"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Card, ErrorState, LevelBadge, LinkButton, PageHeader, ProgressBar, Spinner, Stat, VERDICT_TONE } from "@/components/ui";
import { formatDateTime, plural } from "@/lib/client/format";
import { useResource } from "@/lib/client/use-resource";
import { DIFFICULTY_LABEL, levelFor, TYPE_LABEL, VERDICT_LABEL } from "@/lib/constants";
import type { ExamView, Insight } from "@/lib/types";

function Insights({ title, items, empty }: { title: string; items: Insight[]; empty: string }) {
  return (
    <Card title={title} className="print-keep">
      {items.length ? (
        <ul className="space-y-3">
          {items.map((item, i) => (
            <li key={i} className="text-sm">
              <p className="font-medium">{item.concept}</p>
              <p className="text-slate-600">{item.detail}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {item.questionNumbers.map((n) => <a key={n} href={`#q${n}`} className="mr-2 text-indigo-700">Q{n}</a>)}
              </p>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-slate-600">{empty}</p>}
    </Card>
  );
}

function Block({ label, children }: { label: string; children: string }) {
  if (!children) return null;
  return (
    <div>
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap break-words">{children}</dd>
    </div>
  );
}

export default function ResultPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useResource<ExamView>(`/api/exams/${id}`);
  const [lostOnly, setLostOnly] = useState(false);
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Spinner label="Loading marksheet" />;
  if (data.state !== "completed") {
    return (
      <Alert tone="info" title="This examination has no result yet">
        <LinkButton href={`/exam/${id}`} small className="mt-2">Continue the examination</LinkButton>
      </Alert>
    );
  }
  const { exam, report, questions, answers } = data;
  const base = `/create?subject=${encodeURIComponent(exam.subjectId)}`;
  const shown = questions
    .map((q, i) => ({ q, e: report.evaluations[i]! }))
    .filter(({ q, e }) => !lostOnly || e.marksAwarded < q.marks);

  return (
    <>
      <PageHeader
        title={`Marksheet: ${exam.subject}`}
        subtitle={`${exam.details ? `${exam.details} · ` : ""}${formatDateTime(exam.completedAt!)} · ${DIFFICULTY_LABEL[exam.difficulty]} · ${exam.mode === "source" ? `Source: ${exam.sourceName}` : exam.demo ? "Sample questions" : "General AI knowledge"}${exam.timeTakenMinutes ? ` · ${exam.timeTakenMinutes} min` : ""}`}
        action={<div className="no-print flex gap-2"><Button variant="secondary" onClick={() => window.print()}>Print / Save PDF</Button><LinkButton href={`${base}&focus=weak`}>Practise weak topics</LinkButton></div>}
      />
      <div className="space-y-6">
        {exam.demo ? (
          <Alert tone="warning" title="Demo result — not an AI evaluation">
            Multiple-choice answers are checked exactly. Written answers are scored only by looking for keywords.
          </Alert>
        ) : (
          <p className="text-xs text-slate-500">Marked by AI ({report.evaluator}). AI marking can make mistakes, so check the model answers against your course material.</p>
        )}
        {report.summaryFallback && <Alert tone="warning">The written analysis could not be generated, so this summary was assembled from your question marks.</Alert>}
        {exam.notices.length > 0 && <Alert tone="info"><ul>{exam.notices.map((n) => <li key={n}>{n}</li>)}</ul></Alert>}

        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Marks obtained" value={`${report.marksObtained} / ${report.maxMarks}`} />
          <Stat label="Percentage" value={`${report.percentage}%`} />
          <Stat label="Questions answered" value={`${report.answered} / ${report.total}`} />
        </div>

        <Card title="Overall performance" action={<LevelBadge level={levelFor(report.percentage)} />}>
          <ProgressBar value={report.percentage} level={levelFor(report.percentage)} label="Overall score" />
          <p className="mt-3 text-sm">{report.summary}</p>
        </Card>

        <Card title="Mastery summary" className="print-keep">
          <p className="text-sm">{report.masterySummary}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {([["Demonstrated", report.mastery.demonstrated, "green"], ["Partially understood", report.mastery.partial, "amber"], ["Needs revision", report.mastery.needsRevision, "red"]] as const).map(([label, topics, tone]) => (
              <div key={label} className="rounded-lg border border-slate-200 p-3">
                <Badge tone={tone}>{label}</Badge>
                <ul className="mt-2 space-y-1 text-sm">{topics.length ? topics.map((t) => <li key={t}>{t}</li>) : <li className="text-slate-400">None</li>}</ul>
              </div>
            ))}
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-3">
          <Insights title="Strengths" items={report.strengths} empty="No answer showed a clear strength in this attempt." />
          <Insights title="Conceptual weaknesses" items={report.weaknesses} empty="No conceptual weakness was found." />
          <Insights title="Knowledge gaps" items={report.knowledgeGaps} empty="No knowledge gap was found." />
        </div>

        <Card title="Revision recommendations">
          {report.recommendations.length ? (
            <ul className="space-y-3">
              {report.recommendations.map((r) => (
                <li key={r.topicId} className="print-keep rounded-lg border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{r.topic}</h3>
                    <div className="flex items-center gap-2"><LevelBadge level={r.level} /><span className="text-sm tabular-nums">{r.percentage}%</span></div>
                  </div>
                  <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[9rem_1fr]">
                    <dt className="text-slate-500">Reason</dt><dd>{r.reason}</dd>
                    <dt className="text-slate-500">Focus on</dt><dd>{r.concept}</dd>
                    <dt className="text-slate-500">Practice</dt><dd>{r.practice}</dd>
                  </dl>
                  <Link href={`${base}&topic=${encodeURIComponent(r.topicId)}&focus=weak`} className="no-print mt-2 inline-block text-sm font-medium text-indigo-700">Examine this topic again →</Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-600">Every topic in this examination scored 75% or more.</p>}
        </Card>

        <section aria-labelledby="questions-heading">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="questions-heading" className="text-lg font-semibold">Question-wise evaluation</h2>
            <label className="no-print flex items-center gap-2 text-sm"><input type="checkbox" checked={lostOnly} onChange={(e) => setLostOnly(e.target.checked)} /> Only questions where I lost marks</label>
          </div>
          {!shown.length && <p className="text-sm text-slate-600">You earned full marks on every question.</p>}
          <ol className="space-y-4">
            {shown.map(({ q, e }) => {
              const answer = answers[q.id];
              const given = q.type === "mcq" ? (answer?.selectedOption != null ? q.options?.[answer.selectedOption] ?? "" : "") : answer?.text ?? "";
              return (
                <li key={q.id} id={`q${q.number}`} className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold">Question {q.number}</h3>
                      <Badge tone={VERDICT_TONE[e.verdict]}>{VERDICT_LABEL[e.verdict]}</Badge>
                    </div>
                    <p className="font-semibold tabular-nums">{e.marksAwarded} / {q.marks} marks</p>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{q.topic} · {TYPE_LABEL[q.type]} · {DIFFICULTY_LABEL[q.difficulty]}</p>
                  <p className="mt-3 whitespace-pre-wrap font-medium">{q.text}</p>
                  {q.options && <ol className="mt-2 list-[upper-alpha] space-y-1 pl-5 text-sm">{q.options.map((o, i) => <li key={o}>{o}{i === q.correctOption && <span className="ml-2 font-medium text-emerald-700">✓ correct</span>}</li>)}</ol>}
                  <dl className="mt-4 space-y-3 text-sm">
                    <div className="rounded-lg bg-slate-50 p-3"><Block label="Your answer">{given || "(no answer)"}</Block></div>
                    <Block label="Feedback">{e.feedback}</Block>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Block label="What you did well">{e.didWell}</Block>
                      <Block label="Missing or incorrect">{e.missing}</Block>
                    </div>
                    <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3"><Block label="Model answer">{q.referenceAnswer}</Block></div>
                    <Block label="How to improve">{e.suggestion}</Block>
                  </dl>
                  <details className="mt-3 text-sm">
                    <summary className="font-medium text-indigo-700">Marking scheme{q.sourceReferences.length ? " and source references" : ""}</summary>
                    <ul className="mt-2 space-y-1">{e.rubricAwards.map((r, i) => <li key={i} className="flex justify-between gap-3"><span>{r.point}</span><span className="shrink-0 tabular-nums">{r.awarded} / {r.marks}</span></li>)}</ul>
                    {q.sourceReferences.map((s, i) => <blockquote key={i} className="mt-2 border-l-2 border-slate-300 pl-3 text-slate-600">“{s.quote}” <span className="text-xs wrap-anywhere">— {s.source ?? exam.sourceName}, page {s.sourcePage ?? s.page}</span></blockquote>)}
                  </details>
                </li>
              );
            })}
          </ol>
        </section>
        <p className="no-print text-sm text-slate-600">{plural(report.total, "question")} saved in your <Link href="/history" className="text-indigo-700">examination history</Link>.</p>
      </div>
    </>
  );
}
