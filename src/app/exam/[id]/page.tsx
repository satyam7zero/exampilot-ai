"use client";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ExamRoom } from "@/components/exam-room";
import { Alert, Button, Card, ErrorState, LinkButton, Spinner } from "@/components/ui";
import { api } from "@/lib/client/api";
import { plural, shortList } from "@/lib/client/format";
import { useResource } from "@/lib/client/use-resource";
import { DIFFICULTY_LABEL } from "@/lib/constants";
import type { ExamView } from "@/lib/types";

type Open = Extract<ExamView, { state: "open" }>;
type Submitted = Extract<ExamView, { state: "submitted" }>;

/** Asks the server to mark a submitted paper and shows progress or a retry. */
function Marking({ view, onDone }: { view: Submitted; onDone: () => void }) {
  const [error, setError] = useState(view.evaluationError ?? "");
  const [busy, setBusy] = useState(false);
  const run = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/exams/${view.exam.id}/submit`, { method: "POST", json: {} });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }, [view.exam.id, onDone]);
  // A fresh submission is marked at once; after a failure the student decides when to retry.
  useEffect(() => {
    if (!view.evaluationError) void run();
  }, [run, view.evaluationError]);

  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <Card title="Examination submitted">
        <p className="text-sm text-slate-600">Your answers are saved and locked. {view.answered} of {plural(view.exam.questionCount, "question")} answered.</p>
        {busy && <Spinner label="Evaluating your answers. This can take a minute" />}
        {error && !busy && (
          <div className="mt-4 space-y-3">
            <Alert tone="error" title="Evaluation could not be completed">{error}</Alert>
            <div className="flex gap-2"><Button onClick={run}>Retry evaluation</Button><LinkButton href="/" variant="secondary">Dashboard</LinkButton></div>
          </div>
        )}
      </Card>
    </div>
  );
}

function Briefing({ view, onStarted }: { view: Open; onStarted: () => void }) {
  const { exam } = view;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function begin() {
    setBusy(true);
    try {
      await api(`/api/exams/${exam.id}/start`, { method: "POST" });
      onStarted();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const rows = [
    ["Subject", exam.subject],
    ...(exam.details ? [["Details", exam.details]] : []),
    ["Topics", shortList(exam.topics, 4)],
    ["Material", exam.demo ? "Demo sample questions" : exam.mode === "source" ? `Only “${exam.sourceName}”` : "General AI knowledge (no document)"],
    ["Questions", String(exam.questionCount)],
    ["Total marks", String(exam.maxMarks)],
    ["Difficulty", DIFFICULTY_LABEL[exam.difficulty]],
    ["Time", exam.durationMinutes ? `${exam.durationMinutes} minutes, auto-submits at zero` : `Untimed (about ${exam.estimatedMinutes} minutes of work)`],
  ];
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <Card title="Your examination is ready">
        <dl className="divide-y divide-slate-100 text-sm">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{k}</dt><dd className="min-w-0 text-right font-medium wrap-anywhere">{v}</dd></div>)}
        </dl>
        {exam.notices.length > 0 && <div className="mt-4"><Alert tone="warning"><ul className="space-y-1">{exam.notices.map((n) => <li key={n}>{n}</li>)}</ul></Alert></div>}
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>One question is shown at a time. You can move between questions.</li>
          <li>No hints, answers or marks are shown until you submit.</li>
          <li>Answers are saved automatically.</li>
        </ul>
        {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
        <div className="mt-5 flex gap-2">
          <Button onClick={begin} disabled={busy}>{busy ? "Starting…" : "Begin examination"}</Button>
          <LinkButton href="/" variant="secondary">Later</LinkButton>
        </div>
      </Card>
    </div>
  );
}

export default function ExamPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error, reload, setData } = useResource<ExamView>(`/api/exams/${id}`);
  const completed = data?.state === "completed";
  useEffect(() => {
    if (completed) router.replace(`/results/${id}`);
  }, [completed, id, router]);

  // Drop the old view first so no child keeps working from stale data.
  const refresh = useCallback(() => {
    setData(null);
    reload();
  }, [reload, setData]);

  if (error) return <div className="mx-auto max-w-xl px-4 py-16"><ErrorState message={error} onRetry={reload} /><LinkButton href="/" variant="ghost" className="mt-3">Back to dashboard</LinkButton></div>;
  if (!data || completed) return <Spinner label="Opening examination" />;
  if (data.state === "submitted") return <Marking view={data} onDone={refresh} />;
  if (data.state !== "open") return null;
  if (data.exam.status === "ready") return <Briefing view={data} onStarted={refresh} />;
  return <ExamRoom view={data} onClosed={refresh} />;
}
