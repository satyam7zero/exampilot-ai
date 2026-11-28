"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { plural, shortList } from "@/lib/client/format";
import type { InsightsResponse } from "@/lib/client/types";
import { useResource } from "@/lib/client/use-resource";
import { DIFFICULTY_LABEL, MAX_DESCRIPTION_CHARS, MAX_DURATION_MINUTES, MAX_QUESTIONS, MIN_QUESTIONS, QUESTION_PRESETS } from "@/lib/constants";
import { SAMPLE_SYLLABUS } from "@/lib/syllabus-data";
import type { DifficultySetting, ExamMode, Interpretation, RevisionRequest, SetupRequest, SourceSummary } from "@/lib/types";
import { ACCEPTED_FILES, AttachmentList, rangeError, useAttachments } from "./attachments";
import { Alert, Button, Card, cx, ErrorState, Field, inputClass, LinkButton, PageHeader, Spinner } from "./ui";

const PLACEHOLDER = "Describe your course, subject, topics and what you want to be examined on...";
const EXAMPLES = [
  "AKTU University, B.Tech 1st year, 1st semester, Applied Chemistry, Unit 5, Green Chemistry. Create a 10-question examination using my notes.",
  "Delhi University, B.Com, 2nd year, Financial Accounting, Chapter 4, Depreciation. Create a 15-question examination of medium difficulty using the attached PDF.",
  "Computer Science, Python programming, beginner level, loops and functions. Create 20 questions based on my uploaded study material.",
];
const DEMO_EXAMPLES = ["AKTU, B.Tech 1st year, Applied Chemistry, Green Chemistry. Create a 5-question examination."];
const TIME_PRESETS = [15, 30, 45, 60, 90, 120, 180];

export function CreateExamination() {
  const insights = useResource<InsightsResponse>("/api/insights");
  const sources = useResource<SourceSummary[]>("/api/sources");
  const params = useSearchParams();
  const failed = insights.error ?? sources.error;
  if (failed) return <ErrorState message={failed} onRetry={() => { insights.reload(); sources.reload(); }} />;
  if (!insights.data || !sources.data) return <Spinner />;
  // Remount when a revision link changes the preset.
  return <Setup key={params.toString()} data={insights.data} uploads={sources.data} />;
}

/** The earlier results a revision link points at. */
function revisionFrom(params: URLSearchParams, data: InsightsResponse) {
  const subjectId = params.get("subject");
  if (!subjectId) return null;
  const unitId = params.get("unit") ?? undefined;
  const topicId = params.get("topic") ?? undefined;
  const wanted = params.get("focus");
  const focus: RevisionRequest["focus"] = wanted === "weak" || wanted === "incorrect" ? wanted : "all";
  const own = data.insights.topics.filter((t) => t.subjectId === subjectId);
  const topics = own.filter((t) =>
    topicId ? t.topicId === topicId : unitId ? t.unitId === unitId : focus === "weak" ? t.mastery < 75 : focus === "incorrect" ? t.marks < t.maxMarks : true,
  );
  if (!topics.length) return null;
  const label = topicId ? "Practise a topic" : unitId ? "Revise a unit" : focus === "weak" ? "Weak topics" : focus === "incorrect" ? "Previously incorrect concepts" : "All studied topics";
  return { request: { subjectId, focus, unitId, topicId }, label, subject: topics[0]!.subject, topics: topics.map((t) => t.label) };
}

const wholeNumber = (value: string, min: number, max: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max;
};

function Setup({ data, uploads }: { data: InsightsResponse; uploads: SourceSummary[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const demo = data.ai.mode === "demo";
  const { profile } = data;
  const [revision] = useState(() => revisionFrom(new URLSearchParams(params.toString()), data));
  const attachments = useAttachments(uploads);
  const fileInput = useRef<HTMLInputElement>(null);

  const [description, setDescription] = useState("");
  // An empty control means "take it from the message, otherwise use the default".
  const [count, setCount] = useState("");
  const [customCount, setCustomCount] = useState("");
  const [difficulty, setDifficulty] = useState<"" | DifficultySetting>("");
  const [time, setTime] = useState("");
  const [customTime, setCustomTime] = useState("");
  const [material, setMaterial] = useState<"" | ExamMode>("");
  const [dragging, setDragging] = useState(false);

  const [summary, setSummary] = useState<Interpretation | null>(null);
  const [working, setWorking] = useState<"" | "reading" | "generating">("");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const errorBox = useRef<HTMLDivElement>(null);

  const problems: string[] = [];
  if (count === "custom" && !wholeNumber(customCount, MIN_QUESTIONS, MAX_QUESTIONS)) problems.push(`Enter ${MIN_QUESTIONS} to ${MAX_QUESTIONS} questions.`);
  if (time === "custom" && !wholeNumber(customTime, 1, MAX_DURATION_MINUTES)) problems.push(`Enter a time limit of 1 to ${MAX_DURATION_MINUTES} minutes.`);
  if (attachments.items.some(rangeError)) problems.push("Correct the page range of the attached document.");
  const empty = !description.trim() && !attachments.items.length && !revision;
  const blocked = empty || problems.length > 0 || !!attachments.uploading || !!working;

  useEffect(() => {
    if (!working) return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [working]);
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  async function read() {
    if (blocked) return;
    setWorking("reading");
    setError(null);
    const request: SetupRequest = {
      description: description.trim(),
      sources: attachments.items.map((i) => ({ id: i.source.id, pageRange: i.pageRange })),
      mode: material || undefined,
      questionCount: count ? Number(count === "custom" ? customCount : count) : undefined,
      difficulty: difficulty || undefined,
      durationMinutes: !time ? undefined : time === "none" ? null : Number(time === "custom" ? customTime : time),
      revision: revision?.request,
    };
    try {
      setSummary(await api<Interpretation>("/api/interpret", { method: "POST", json: request }));
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e as ApiError);
    }
    setWorking("");
  }

  async function generate() {
    if (!summary || summary.problems.length) return;
    setWorking("generating");
    setError(null);
    try {
      const { id } = await api<{ id: string }>("/api/exams", { method: "POST", json: summary.config });
      router.push(`/exam/${id}`);
    } catch (e) {
      setError(e as ApiError);
      setWorking("");
    }
  }

  const unsupported = (error?.details?.unsupported ?? []) as { topicId: string; topic: string; reason: string }[];
  const maxQuestions = Number(error?.details?.maxQuestions ?? 0);

  function updateSummary(change: Partial<Interpretation["config"]>, label: string, value: string) {
    if (!summary) return;
    setSummary({
      ...summary,
      config: { ...summary.config, ...change },
      rows: summary.rows.map((r) => (r.label.startsWith(label) ? { label: r.label, value } : r)),
    });
    setError(null);
  }

  const errorAlert = error && (
    <div ref={errorBox}>
      <Alert tone="error" title={summary ? "Examination not created" : "Your request could not be read"}>
        <p className="break-words">{error.message}</p>
        {summary && error.code === "NETWORK" && <p className="mt-1">A long generation may still finish: check Examination History before trying again.</p>}
        {summary && unsupported.length > 0 && (
          <>
            <ul className="mt-2 list-disc pl-5">{unsupported.map((u) => <li key={u.topicId}><strong>{u.topic}</strong>: {u.reason}</li>)}</ul>
            {unsupported.length < summary.config.topics.length && (
              <Button
                small
                variant="secondary"
                className="mt-2"
                onClick={() => {
                  const topics = summary.config.topics.filter((t) => !unsupported.some((u) => u.topicId === t.topicId));
                  updateSummary({ topics }, "Topics", topics.map((t) => t.topic).join(", "));
                }}
              >
                Remove these topics
              </Button>
            )}
          </>
        )}
        {summary && maxQuestions > 0 && (
          <Button small variant="secondary" className="mt-2" onClick={() => updateSummary({ questionCount: maxQuestions }, "Questions", String(maxQuestions))}>
            Use {plural(maxQuestions, "question")}
          </Button>
        )}
      </Alert>
    </div>
  );

  if (working === "generating" && summary) {
    return (
      <Card className="mx-auto mt-10 max-w-lg text-center">
        <Spinner label={demo ? "Preparing sample examination" : "Setting your examination"} />
        <p className="text-sm text-slate-600">
          {demo
            ? "Loading sample questions."
            : `The examiner is ${summary.config.mode === "source" ? "checking your material, " : ""}writing ${plural(summary.config.questionCount, "question")} and verifying each one. Larger papers can take a few minutes. Keep this page open.`}
        </p>
        <p className="mt-2 text-xs text-slate-500 tabular-nums">{elapsed}s elapsed</p>
      </Card>
    );
  }

  if (summary) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Check your examination" subtitle="Questions are written only after you confirm." />
        <div className="space-y-4">
          <Card title="Examination summary">
            <dl className="divide-y divide-slate-100 text-sm">
              {summary.rows.map((r) => (
                <div key={r.label} className="grid gap-x-4 py-2 sm:grid-cols-[11rem_1fr]">
                  <dt className="text-slate-500">{r.label}</dt>
                  <dd className="min-w-0 font-medium break-words">{r.value}</dd>
                </div>
              ))}
            </dl>
            {summary.config.description && (
              <details className="mt-3 text-sm">
                <summary className="text-slate-600">Your description</summary>
                <p className="mt-2 rounded-lg bg-slate-50 p-3 break-words whitespace-pre-wrap">{summary.config.description}</p>
              </details>
            )}
            {summary.reader === "ai" && <p className="mt-3 text-xs text-slate-500">These details were read from your description by AI. If anything is wrong, edit the description.</p>}
          </Card>
          {summary.problems.length > 0 && (
            <Alert tone="error" title="Change this before generating">
              <ul className="space-y-1">{summary.problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </Alert>
          )}
          {summary.warnings.length > 0 && (
            <Alert tone="warning" title="Please note">
              <ul className="space-y-1">{summary.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </Alert>
          )}
          {errorAlert}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => { setSummary(null); setError(null); }}>Edit description</Button>
            <Button disabled={summary.problems.length > 0} onClick={generate}>Generate examination</Button>
          </div>
        </div>
      </div>
    );
  }

  const reading = working === "reading";

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Create Examination" subtitle="Tell the examiner what you are studying, in your own words. Any university, course or subject." />
      <div className="space-y-4">
        {demo && (
          <Alert tone="warning" title="Demo mode">
            <p>Without an AI API key you get fixed sample questions, only for: {SAMPLE_SYLLABUS.subjects.map((s) => s.name).join(", ")}. Descriptions are read by simple pattern matching and files are not examined.</p>
            <LinkButton href="/settings#ai" variant="secondary" small className="mt-2">Set up the AI examiner</LinkButton>
          </Alert>
        )}
        {params.get("subject") && !revision && <Alert tone="info">There are no matching results to revise. Describe a new examination instead.</Alert>}
        {revision && (
          <Alert tone="info" title={`Revision: ${revision.label} · ${revision.subject}`}>
            <p className="break-words">New questions will be written on: {shortList(revision.topics, 6)}. You can add instructions below, or leave the box empty.</p>
            <Button small variant="secondary" className="mt-2" onClick={() => router.replace("/create")}>Start a different examination</Button>
          </Alert>
        )}

        <form
          className={cx("space-y-3 rounded-2xl border bg-white p-3 shadow-sm sm:p-4", dragging ? "border-indigo-500 ring-2 ring-indigo-200" : "border-slate-300")}
          onSubmit={(e) => { e.preventDefault(); void read(); }}
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!reading) void attachments.add(Array.from(e.dataTransfer.files as FileList));
          }}
        >
          <textarea
            aria-label="Describe your examination"
            className="min-h-36 w-full resize-y border-0 bg-transparent px-1 py-1 text-base text-slate-900 placeholder:text-slate-400"
            placeholder={PLACEHOLDER}
            maxLength={MAX_DESCRIPTION_CHARS}
            value={description}
            disabled={reading}
            onChange={(e) => { setDescription(e.target.value); setError(null); }}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void read(); } }}
          />
          <fieldset className="min-w-0 space-y-3 empty:hidden" disabled={reading}>
            <AttachmentList attachments={attachments} />
          </fieldset>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" small disabled={reading} onClick={() => fileInput.current?.click()}>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.4 11 12.2 20.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8L15.1 6" /></svg>
              Attach study material
            </Button>
            <input
              ref={fileInput}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-label="Upload study material"
              accept={ACCEPTED_FILES}
              onChange={(e) => { const files = Array.from((e.target.files ?? []) as ArrayLike<File>); e.target.value = ""; if (files.length) void attachments.add(files); }}
            />
            {attachments.unattached.length > 0 && (
              <select aria-label="Attach an earlier upload" className={`${inputClass} w-auto max-w-full min-w-0 py-1.5`} value="" disabled={reading} onChange={(e) => attachments.attach(e.target.value)}>
                <option value="">Earlier uploads…</option>
                {attachments.unattached.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            <span className="text-xs text-slate-500">PDF, Word (.docx), .txt or .md</span>
          </div>

          <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-4">
            <div className="min-w-0 space-y-2">
              <Field label="Questions">
                <select className={inputClass} value={count} disabled={reading} onChange={(e) => setCount(e.target.value)}>
                  <option value="">Auto</option>
                  {QUESTION_PRESETS.map((n) => <option key={n} value={n}>{n}</option>)}
                  <option value="custom">Custom</option>
                </select>
              </Field>
              {count === "custom" && <input type="number" inputMode="numeric" min={MIN_QUESTIONS} max={MAX_QUESTIONS} aria-label="Number of questions" placeholder="How many" className={inputClass} value={customCount} onChange={(e) => setCustomCount(e.target.value)} />}
            </div>
            <div className="min-w-0">
              <Field label="Difficulty">
                <select className={inputClass} value={difficulty} disabled={reading} onChange={(e) => setDifficulty(e.target.value as DifficultySetting | "")}>
                  <option value="">Auto</option>
                  {(["easy", "medium", "hard", "mixed"] as const).map((d) => <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>)}
                </select>
              </Field>
            </div>
            <div className="min-w-0 space-y-2">
              <Field label="Time limit">
                <select className={inputClass} value={time} disabled={reading} onChange={(e) => setTime(e.target.value)}>
                  <option value="">Auto</option>
                  <option value="none">Untimed</option>
                  {TIME_PRESETS.map((n) => <option key={n} value={n}>{n} minutes</option>)}
                  <option value="custom">Custom</option>
                </select>
              </Field>
              {time === "custom" && <input type="number" inputMode="numeric" min={1} max={MAX_DURATION_MINUTES} aria-label="Time limit in minutes" placeholder="Minutes" className={inputClass} value={customTime} onChange={(e) => setCustomTime(e.target.value)} />}
            </div>
            <div className="min-w-0">
              <Field label="Material">
                <select className={inputClass} value={material} disabled={reading} onChange={(e) => setMaterial(e.target.value as ExamMode | "")}>
                  <option value="">Auto</option>
                  <option value="source">Only my files</option>
                  <option value="syllabus">General knowledge</option>
                </select>
              </Field>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Auto follows your description. Otherwise: {plural(profile.defaultQuestionCount, "question")}, {DIFFICULTY_LABEL[profile.defaultDifficulty].toLowerCase()} difficulty,{" "}
            {profile.defaultDuration ? `${profile.defaultDuration} minutes` : "untimed"}
            {demo ? "." : ", and only your files when you attach any (general AI knowledge when you do not)."}
          </p>
          {problems.length > 0 && <ul className="text-sm text-red-700">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          <div className="flex justify-end">
            <Button type="submit" className="w-full sm:w-auto" disabled={blocked}>{reading ? "Reading your request…" : "Generate Examination"}</Button>
          </div>
          {reading && <p role="status" className="text-right text-xs text-slate-500 tabular-nums">{demo ? "" : "Understanding your description and material. "}{elapsed}s</p>}
        </form>
        {errorAlert}

        {!description && !revision && (
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">For example</p>
            <ul className="space-y-2">
              {(demo ? DEMO_EXAMPLES : EXAMPLES).map((example) => (
                <li key={example}>
                  <button type="button" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm text-slate-600 hover:border-indigo-300 hover:bg-indigo-50" onClick={() => setDescription(example)}>{example}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
