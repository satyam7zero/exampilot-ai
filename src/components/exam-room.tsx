"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { formatClock, plural, shortList } from "@/lib/client/format";
import { MAX_ANSWER_CHARS, TYPE_LABEL } from "@/lib/constants";
import type { Answer, ExamView, PublicQuestion } from "@/lib/types";
import { Alert, Badge, Button, cx, Dialog, ProgressBar } from "./ui";

type Open = Extract<ExamView, { state: "open" }>;
type Answers = Record<string, Answer>;

const draftKey = (id: string) => `exampilot:draft:${id}`;

/** Browser backup of answers, used only if the server could not be reached. */
function readDraft(id: string): Answers {
  try {
    return JSON.parse(localStorage.getItem(draftKey(id)) ?? "{}");
  } catch {
    return {};
  }
}
function writeDraft(id: string, answers: Answers | null) {
  try {
    if (answers) localStorage.setItem(draftKey(id), JSON.stringify(answers));
    else localStorage.removeItem(draftKey(id));
  } catch {
    // Storage can be unavailable; the server copy is the main one.
  }
}

const has = (q: PublicQuestion, a?: Answer) => !!a && (q.type === "mcq" ? a.selectedOption !== null : a.text.trim() !== "");

export function ExamRoom({ view, onClosed }: { view: Open; onClosed: () => void }) {
  const { exam, questions } = view;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answers>(view.answers);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "offline">("saved");
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [remaining, setRemaining] = useState(view.remainingMs);
  const [deadline] = useState(() => (view.remainingMs === null ? null : performance.now() + view.remainingMs));

  const latest = useRef<Answers>(view.answers);
  const dirty = useRef(new Set<string>());
  const saving = useRef(false);
  const submitted = useRef(false);

  const pending = () => Object.fromEntries([...dirty.current].map((id) => [id, latest.current[id]!]));

  const flush = useCallback(async () => {
    if (saving.current || submitted.current || !dirty.current.size) return;
    saving.current = true;
    setSaveState("saving");
    const batch = pending();
    try {
      await api(`/api/exams/${exam.id}/answers`, { method: "PUT", json: { answers: batch } });
      for (const [id, answer] of Object.entries(batch)) {
        if (latest.current[id] === answer) dirty.current.delete(id);
      }
      setSaveState(dirty.current.size ? "saving" : "saved");
    } catch (e) {
      // The server closes the paper when time is up or it was submitted elsewhere.
      if (e instanceof ApiError && (e.code === "EXAM_CLOSED" || e.code === "NOT_FOUND")) {
        writeDraft(exam.id, null);
        onClosed();
      } else setSaveState("offline");
    } finally {
      saving.current = false;
    }
  }, [exam.id, onClosed]);

  const change = useCallback(
    (id: string, patch: Partial<Answer>) => {
      const previous = latest.current[id] ?? { text: "", selectedOption: null, updatedAt: "" };
      const next = { ...previous, ...patch, updatedAt: new Date().toISOString() };
      latest.current = { ...latest.current, [id]: next };
      dirty.current.add(id);
      writeDraft(exam.id, latest.current);
      setAnswers(latest.current);
      setSaveState("saving");
    },
    [exam.id],
  );

  // Recover answers that were typed but never reached the server.
  useEffect(() => {
    for (const [id, draft] of Object.entries(readDraft(exam.id))) {
      const server = latest.current[id];
      if (questions.some((q) => q.id === id) && (!server || draft.updatedAt > server.updatedAt)) {
        latest.current = { ...latest.current, [id]: draft };
        dirty.current.add(id);
      }
    }
    setAnswers(latest.current);
  }, [exam.id, questions]);

  // Save shortly after typing stops, and keep retrying anything unsaved.
  useEffect(() => {
    const timer = setTimeout(flush, 800);
    return () => clearTimeout(timer);
  }, [answers, flush]);
  useEffect(() => {
    const timer = setInterval(flush, 5000);
    return () => clearInterval(timer);
  }, [flush]);

  useEffect(() => {
    const leave = () => {
      if (!dirty.current.size || submitted.current) return;
      void fetch(`/api/exams/${exam.id}/answers`, { method: "PUT", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ answers: pending() }) }).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [exam.id]);

  const submit = useCallback(async () => {
    if (submitted.current) return;
    submitted.current = true;
    setSubmitting(true);
    setConfirming(false);
    setSubmitError("");
    try {
      await api(`/api/exams/${exam.id}/submit`, { method: "POST", json: { answers: latest.current } });
      writeDraft(exam.id, null);
      onClosed();
    } catch (e) {
      // Marking may have failed after the paper was accepted. Ask the server which it was.
      const current = await api<ExamView>(`/api/exams/${exam.id}`).catch(() => null);
      if (current && current.state !== "open") {
        writeDraft(exam.id, null);
        onClosed();
        return;
      }
      submitted.current = false;
      setSubmitting(false);
      setSubmitError((e as Error).message);
    }
  }, [exam.id, onClosed]);

  useEffect(() => {
    if (deadline === null) return;
    const tick = () => setRemaining(Math.max(0, deadline - performance.now()));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [deadline]);

  const timeUp = remaining !== null && remaining <= 0;
  useEffect(() => {
    if (!timeUp) return;
    void submit();
    // If the network is down at zero, keep trying.
    const timer = setInterval(() => void submit(), 4000);
    return () => clearInterval(timer);
  }, [timeUp, submit]);

  const q = questions[index]!;
  const answer = answers[q.id];
  const answeredCount = questions.filter((x) => has(x, answers[x.id])).length;
  const unanswered = questions.filter((x) => !has(x, answers[x.id]));
  const go = (i: number) => {
    setIndex(i);
    void flush();
    window.scrollTo({ top: 0 });
  };

  if (submitting) {
    return (
      <div role="status" className="mx-auto max-w-md px-4 py-24 text-center">
        <span className="mx-auto block size-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
        <h1 className="mt-4 text-lg font-semibold">{timeUp ? "Time is up. Submitting" : "Submitting your examination"}</h1>
        <p className="mt-1 text-sm text-slate-600">Your answers are being evaluated. This can take a minute.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{exam.subject}</p>
            <p className="truncate text-xs text-slate-500" title={exam.topics.join(", ")}>{shortList(exam.topics, 2)}</p>
          </div>
          {remaining !== null && (
            <div role="timer" aria-label="Time remaining" className={cx("rounded-lg border px-3 py-1.5 text-lg font-semibold tabular-nums", remaining <= 60_000 ? "border-red-300 bg-red-50 text-red-700" : remaining <= 300_000 ? "border-amber-300 bg-amber-50 text-amber-800" : "border-slate-300")}>
              {formatClock(remaining)}
            </div>
          )}
          <Button onClick={() => { void flush(); setConfirming(true); }}>Submit examination</Button>
        </div>
        <ProgressBar value={(answeredCount / questions.length) * 100} label={`${answeredCount} of ${questions.length} answered`} />
      </header>

      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-5 lg:grid-cols-[1fr_17rem]">
        <div className="min-w-0 space-y-4">
          {submitError && <Alert tone="error" title="Not submitted">{submitError} Your answers are kept. Try again.</Alert>}
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6" aria-labelledby="question-text">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-sm font-semibold text-indigo-700">Question {q.number} of {questions.length}</h1>
              <div className="flex gap-2"><Badge>{TYPE_LABEL[q.type]}</Badge><Badge tone="indigo">{plural(q.marks, "mark")}</Badge></div>
            </div>
            <p id="question-text" className="mt-3 whitespace-pre-wrap text-lg leading-relaxed text-slate-900">{q.text}</p>

            {q.type === "mcq" ? (
              <fieldset className="mt-5 space-y-2">
                <legend className="sr-only">Choose one option</legend>
                {q.options?.map((option, i) => (
                  <label key={option} className={cx("flex items-start gap-3 rounded-lg border p-3", answer?.selectedOption === i ? "border-indigo-500 bg-indigo-50" : "border-slate-200 hover:bg-slate-50")}>
                    <input type="radio" name={q.id} className="mt-1" checked={answer?.selectedOption === i} onChange={() => change(q.id, { selectedOption: i })} />
                    <span>{option}</span>
                  </label>
                ))}
                {answer?.selectedOption != null && <Button variant="ghost" small onClick={() => change(q.id, { selectedOption: null })}>Clear selection</Button>}
              </fieldset>
            ) : (
              <div className="mt-5">
                <label htmlFor="answer" className="mb-1 block text-sm font-medium">Your answer</label>
                <textarea
                  id="answer"
                  key={q.id}
                  className="min-h-64 w-full resize-y rounded-lg border border-slate-300 p-3 leading-relaxed"
                  placeholder={q.type === "numerical" ? "Show the formula, steps, calculation and units." : "Write your answer here."}
                  maxLength={MAX_ANSWER_CHARS}
                  disabled={timeUp}
                  value={answer?.text ?? ""}
                  onChange={(e) => change(q.id, { text: e.target.value })}
                  onBlur={() => void flush()}
                />
              </div>
            )}
            <p aria-live="polite" className={cx("mt-2 text-xs", saveState === "offline" ? "text-red-700" : "text-slate-500")}>
              {saveState === "saved" ? "All answers saved" : saveState === "saving" ? "Saving…" : "Could not reach the server. Kept in this browser and retrying."}
            </p>
          </section>

          <div className="flex justify-between gap-2">
            <Button variant="secondary" disabled={index === 0} onClick={() => go(index - 1)}>← Previous</Button>
            {index < questions.length - 1 ? (
              <Button onClick={() => go(index + 1)}>Next →</Button>
            ) : (
              <Button onClick={() => { void flush(); setConfirming(true); }}>Review and submit</Button>
            )}
          </div>
        </div>

        <aside className="h-fit rounded-xl border border-slate-200 bg-white p-4 lg:sticky lg:top-24">
          <h2 className="text-sm font-semibold">Questions</h2>
          <p className="mb-3 text-xs text-slate-500">{answeredCount} answered · {unanswered.length} unanswered</p>
          <nav aria-label="Question navigation" className="grid grid-cols-6 gap-2 sm:grid-cols-10 lg:grid-cols-5">
            {questions.map((x, i) => {
              const done = has(x, answers[x.id]);
              return (
                <button key={x.id} type="button" onClick={() => go(i)} aria-current={i === index ? "step" : undefined} aria-label={`Question ${x.number}, ${done ? "answered" : "unanswered"}${i === index ? ", currently viewing" : ""}`} className={cx("h-9 rounded-md border text-sm font-medium tabular-nums", done ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-white text-slate-700", i === index && "ring-2 ring-indigo-600 ring-offset-2")}>
                  {x.number}
                </button>
              );
            })}
          </nav>
          <ul className="mt-4 space-y-1 text-xs text-slate-600">
            <li className="flex items-center gap-2"><span className="size-3 rounded border border-slate-300" /> Unanswered</li>
            <li className="flex items-center gap-2"><span className="size-3 rounded bg-emerald-600" /> Answered</li>
            <li className="flex items-center gap-2"><span className="size-3 rounded ring-2 ring-indigo-600" /> Currently viewing</li>
          </ul>
          <Link href="/" className="mt-4 block text-xs text-slate-500 underline">
            Leave for now ({remaining === null ? "you can resume later" : "the timer keeps running"})
          </Link>
        </aside>
      </div>

      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Submit examination?"
        actions={<><Button variant="secondary" onClick={() => setConfirming(false)}>Continue examination</Button><Button onClick={submit}>Submit now</Button></>}
      >
        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3"><p className="text-2xl font-semibold">{answeredCount}</p><p className="text-xs">Answered</p></div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-2xl font-semibold">{unanswered.length}</p><p className="text-xs">Unanswered</p></div>
        </div>
        {unanswered.length > 0 && (
          <div className="mt-3">
            <p>Unanswered questions get zero marks. Go to:</p>
            <div className="mt-2 flex flex-wrap gap-2">{unanswered.map((x) => <Button key={x.id} variant="secondary" small onClick={() => { setConfirming(false); go(x.number - 1); }}>Q{x.number}</Button>)}</div>
          </div>
        )}
        <p className="mt-3 text-slate-600">You cannot change answers after submitting.</p>
      </Dialog>
    </div>
  );
}
