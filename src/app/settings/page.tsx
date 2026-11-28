"use client";
import { useState } from "react";
import { Alert, Badge, Button, Card, Dialog, ErrorState, Field, inputClass, PageHeader, Spinner } from "@/components/ui";
import { api } from "@/lib/client/api";
import { formatDate, plural } from "@/lib/client/format";
import { useResource } from "@/lib/client/use-resource";
import { DIFFICULTY_LABEL, MAX_DURATION_MINUTES, MAX_QUESTIONS } from "@/lib/constants";
import type { AiStatus, DifficultySetting, Profile, SourceSummary } from "@/lib/types";

function ProfileForm({ initial }: { initial: Profile }) {
  const [p, setP] = useState(initial);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<Profile>) => { setP({ ...p, ...patch }); setMessage(null); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      setP(await api<Profile>("/api/profile", { method: "PUT", json: p }));
      setMessage({ ok: true, text: "Saved." });
    } catch (error) {
      setMessage({ ok: false, text: (error as Error).message });
    }
  }
  return (
    <Card title="Profile">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input className={inputClass} value={p.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="College"><input className={inputClass} value={p.college} maxLength={120} onChange={(e) => set({ college: e.target.value })} /></Field>
        <Field label="University or school" hint="Optional."><input className={inputClass} value={p.university} onChange={(e) => set({ university: e.target.value })} /></Field>
        <Field label="Course" hint="Optional."><input className={inputClass} value={p.course} onChange={(e) => set({ course: e.target.value })} /></Field>
        <Field label="Year or semester" hint="Optional."><input className={inputClass} value={p.semester} onChange={(e) => set({ semester: e.target.value })} /></Field>
        <Field label="Default number of questions"><input type="number" min={1} max={MAX_QUESTIONS} className={inputClass} value={p.defaultQuestionCount || ""} onChange={(e) => set({ defaultQuestionCount: Number(e.target.value) })} /></Field>
        <Field label="Default difficulty"><select className={inputClass} value={p.defaultDifficulty} onChange={(e) => set({ defaultDifficulty: e.target.value as DifficultySetting })}>{(["easy", "medium", "hard", "mixed"] as const).map((d) => <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>)}</select></Field>
        <Field label="Default time limit (minutes)" hint="Leave empty for untimed."><input type="number" min={1} max={MAX_DURATION_MINUTES} className={inputClass} value={p.defaultDuration ?? ""} onChange={(e) => set({ defaultDuration: e.target.value ? Number(e.target.value) : null })} /></Field>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit">Save profile</Button>
          {message && <span role="status" className={message.ok ? "text-sm text-emerald-700" : "text-sm text-red-700"}>{message.text}</span>}
        </div>
      </form>
    </Card>
  );
}

export default function SettingsPage() {
  const profile = useResource<Profile>("/api/profile");
  const ai = useResource<AiStatus>("/api/status");
  const sources = useResource<SourceSummary[]>("/api/sources");
  const [confirm, setConfirm] = useState<{ title: string; text: string; run: () => Promise<unknown> } | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  async function download() {
    setExporting(true);
    try {
      const data = await api<unknown>("/api/data");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: "exampilot-backup.json" });
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError((e as Error).message);
    }
    setExporting(false);
  }

  async function runConfirmed() {
    const action = confirm;
    setConfirm(null);
    try {
      await action?.run();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (profile.error) return <ErrorState message={profile.error} onRetry={profile.reload} />;
  if (!profile.data) return <Spinner label="Loading settings" />;

  return (
    <>
      <PageHeader title="Profile and Settings" />
      <div className="space-y-6">
        {error && <Alert tone="error">{error}</Alert>}
        <ProfileForm initial={profile.data} />

        <div id="ai" className="scroll-mt-20">
          <Card title="AI examiner" action={ai.data && <Badge tone={ai.data.mode === "live" ? "green" : "amber"}>{ai.data.mode === "live" ? "API key configured" : "Demo mode"}</Badge>}>
            {ai.data?.mode === "live" ? (
              <dl className="grid gap-1 text-sm sm:grid-cols-[12rem_1fr]">
                <dt className="text-slate-500">Provider</dt><dd>{ai.data.provider}</dd>
                <dt className="text-slate-500">Question model</dt><dd>{ai.data.model}</dd>
                <dt className="text-slate-500">Checking and marking model</dt><dd>{ai.data.evalModel}</dd>
              </dl>
            ) : (
              <div className="space-y-2 text-sm">
                <p>{ai.data?.reason}</p>
                <ol className="list-decimal space-y-1 pl-5">
                  <li>Copy <code>.env.example</code> to <code>.env.local</code> in the project folder.</li>
                  <li>Set <code>GEMINI_API_KEY</code>, or <code>AI_API_KEY</code> with <code>AI_MODEL</code>.</li>
                  <li>Restart the app.</li>
                </ol>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">API keys are read only on the server and are never sent to the browser. In live mode, your selected source pages and answers are sent to the AI provider.</p>
          </Card>
        </div>

        <Card title="Uploaded source material">
          {sources.error && <ErrorState message={sources.error} onRetry={sources.reload} />}
          {sources.data?.length === 0 && <p className="text-sm text-slate-600">No documents uploaded. Upload them while creating an examination.</p>}
          <ul className="divide-y divide-slate-100">
            {sources.data?.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0 text-sm"><p className="font-medium break-all">{s.name}</p><p className="text-xs text-slate-500">{plural(s.pageCount, s.realPages ? "page" : "part")} · uploaded {formatDate(s.createdAt)}</p></div>
                <Button small variant="danger" onClick={() => setConfirm({ title: "Delete this document?", text: `“${s.name}” will be removed. Past examinations and marksheets are kept.`, run: async () => { await api(`/api/sources/${s.id}`, { method: "DELETE" }); sources.reload(); } })}>Delete</Button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Your data">
          <p className="mb-3 text-sm text-slate-600">Everything is stored in the <code>data</code> folder on the computer running ExamPilot.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={download} disabled={exporting}>{exporting ? "Preparing…" : "Download backup (JSON)"}</Button>
            <Button variant="danger" onClick={() => setConfirm({ title: "Delete all data?", text: "All examinations, results, uploads, and your profile will be permanently deleted.", run: async () => { await api("/api/data", { method: "DELETE" }); window.location.assign("/"); } })}>Delete all data</Button>
          </div>
        </Card>
      </div>
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.title ?? ""} actions={<><Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button><Button variant="danger" onClick={runConfirmed}>Delete</Button></>}>
        {confirm?.text}
      </Dialog>
    </>
  );
}
