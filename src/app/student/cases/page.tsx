"use client";

// 学生端 · 病例库（紧凑列表：资料学习 + 可推演病例入口）
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, FolderOpen, Layers, Loader2, PlayCircle } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PageError } from "@/components/page-error";
import { ActiveSessionDialog } from "@/components/active-session-dialog";
import { apiFetch } from "@/lib/client/api";
import { requestStartSession, type SessionConflict } from "@/lib/client/start-session";
import { useRequireRole } from "@/lib/client/use-auth";
import { cn } from "@/lib/utils";

interface CaseRow {
  id: string; title: string; disease: string; difficulty: number; summary: string;
  playable: boolean; publishedVersion: string; publishedAt: string | null; knowledgeRoot: string | null;
}
interface PretestState { total: number; bestScore: number | null; passed: boolean; attempts: number; lastScore: number | null }

const DIFFICULTY_TEXT: Record<number, { label: string; cls: string }> = {
  1: { label: "基础", cls: "bg-slate-100 text-slate-600" },
  2: { label: "基础", cls: "bg-slate-100 text-slate-600" },
  3: { label: "进阶", cls: "bg-navy-900/5 text-navy-700" },
  4: { label: "危重", cls: "bg-warning/10 text-warning" },
  5: { label: "危重", cls: "bg-warning/10 text-warning" },
};

export default function StudentCasesPage() {
  const router = useRouter();
  const { me, authError } = useRequireRole("student");
  const [cases, setCases] = useState<CaseRow[] | null>(null);
  const [pretest, setPretest] = useState<Record<string, PretestState>>({});

  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SessionConflict | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [d, preRes] = await Promise.all([
        apiFetch<{ cases: CaseRow[] }>("/api/student/cases"),
        apiFetch<{ states: Record<string, PretestState> }>("/api/student/pretest").catch(() => null),
      ]);
      setCases(d.cases);
      if (preRes) { setPretest(preRes.states); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "病例库加载失败");
    }
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  async function startSession(caseId: string, abandonActive = false) {
    setStarting(caseId);
    setStartError(null);
    const r = await requestStartSession(caseId, abandonActive);
    if (r.kind === "ok") {
      router.push(`/student/session/${r.sessionId}`);
      return;
    }
    setStarting(null);
    if (r.kind === "conflict") setConflict(r.conflict);
    else setStartError(r.message);
  }

  if (authError) return <PageError message={authError} />;
  if (error) return <PageError message={error} onRetry={() => void load()} />;
  if (!me || !cases) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-navy-900/50" />
      </div>
    );
  }

  return (
    <AppShell role="student" userName={me.name}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-bold leading-7 text-text-primary">
            <FolderOpen className="h-6 w-6 text-teal-600" /> 病例库
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            已发布病例 {cases.length} 个 · 先完成该病 5 题前置知识测试（≥3 题），通过后可进入模拟诊疗
          </p>
        </div>
        <button
          type="button"
          onClick={() => router.push("/student/catalog")}
          className="hover-lift flex items-center gap-1.5 rounded-md border border-teal-600/30 bg-teal-050 px-3 py-2 text-xs font-medium text-teal-600"
        >
          <Layers className="h-3.5 w-3.5" /> 按疾病导航浏览：消化病学 › 消化系统疾病 › …
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {startError && (
        <p className="mt-4 rounded-md border border-danger/30 bg-danger/5 px-4 py-2 text-xs text-danger" role="alert">{startError}</p>
      )}

      <div className="mt-5 overflow-hidden rounded-lg border border-border bg-surface">
        <ul className="divide-y divide-border">
          {cases.map((c) => {
            const diff = DIFFICULTY_TEXT[c.difficulty] ?? DIFFICULTY_TEXT[3];
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-text-primary">{c.title}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", diff.cls)}>{diff.label}</span>
                    <span className="font-mono text-[10px] text-text-secondary/70">{"★".repeat(c.difficulty)}</span>
                    {c.playable ? (
                      <span className="rounded-full bg-teal-050 px-2 py-0.5 text-[10px] font-medium text-teal-600">可推演</span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">资料学习</span>
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-text-secondary">{c.disease}</p>
                  <p className="mt-1 line-clamp-2 max-w-3xl text-xs leading-5 text-text-secondary/80">{c.summary}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.push(`/student/cases/${c.id}`)}
                    className="btn-press flex h-[36px] items-center gap-1.5 rounded-md bg-teal-600 px-3.5 text-xs font-semibold text-white transition hover:bg-teal-600/90"
                  >
                    <BookOpen className="h-3.5 w-3.5" /> 病例学习与前置测试
                  </button>
                  {c.playable && (pretest[c.id]?.passed ? (
                    <button
                      type="button"
                      disabled={starting !== null}
                      onClick={() => void startSession(c.id)}
                      className="hover-lift btn-press flex h-[36px] items-center gap-1.5 rounded-md border border-border px-3 text-xs text-text-secondary transition-colors hover:border-navy-700/30 hover:text-text-primary disabled:opacity-50"
                    >
                      {starting === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
                      直接模拟
                    </button>
                  ) : (
                    <button
                      type="button"
                      title="通过该病 5 题前置知识测试（≥3 题）后可直接模拟"
                      onClick={() => router.push(`/student/cases/${c.id}`)}
                      className="hover-lift btn-press flex h-[36px] items-center gap-1.5 rounded-md border border-dashed border-border px-3 text-xs text-text-secondary/70 transition-colors hover:border-teal-600/40 hover:text-teal-600"
                    >
                      <PlayCircle className="h-3.5 w-3.5" />
                      {pretest[c.id]?.attempts
                        ? `前置测试未通过（最好 ${pretest[c.id].bestScore}/${pretest[c.id].total}）`
                        : "通过前置测试后可模拟"}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      {conflict && (
        <ActiveSessionDialog
          conflict={conflict}
          busy={starting !== null}
          onResume={() => router.push(`/student/session/${conflict.activeSessionId}`)}
          onAbandon={() => { const c = conflict; setConflict(null); void startSession(c.caseId, true); }}
          onClose={() => setConflict(null)}
        />
      )}
    </AppShell>
  );
}
