"use client";

// 学生首页（临床推演）
// 上半区 5 区块：1 当前学习任务（含主按钮）2 最近一次模拟结果 3 课程学习进度 4 最近复盘记录 5 课程知识图谱轻量入口
// 下半区「选择病例」：按疾病分类分组展示全部已上线病例卡（中性标题+前置测试状态章），
// 主链路：选病例 → 病例学习与 5 题前置知识测试（≥3 题通过 · 硬门禁）→ 进入模拟诊疗
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight, ArrowUpRight, ClipboardCheck, FileText, Loader2, Network,
  PlayCircle, ShieldAlert, Target,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PageError } from "@/components/page-error";
import { ActiveSessionDialog } from "@/components/active-session-dialog";
import { apiFetch, fmtSimTime } from "@/lib/client/api";
import { requestStartSession, type SessionConflict } from "@/lib/client/start-session";
import { useRequireRole } from "@/lib/client/use-auth";
import { cn } from "@/lib/utils";

interface SessionRow {
  id: string; caseId: string; caseTitle: string;
  status: "active" | "paused" | "completed" | "aborted"; state: string; simMinute: number;
  createdAt: string; completedAt: string | null; finalScore: number | null;
  capScore: number | null; safetyCount: number;
}
interface CatalogCase {
  id: string; navName: string; title: string; disease: string; difficulty: number;
  playable: boolean; publishedAt: string | null;
}
interface CatalogSub { code: string; name: string; kpCount: number; cases: CatalogCase[] }
interface CatalogCat { id: string; name: string; caseCount: number; playableCount: number; subs: CatalogSub[] }
interface PretestState { total: number; bestScore: number | null; passed: boolean; attempts: number; lastScore: number | null }

type NextAction =
  | { key: "start" | "resume" | "debrief"; label: string; desc: string };

export default function StudentHome() {
  const router = useRouter();
  const { me, authError } = useRequireRole("student");
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [kpTotal, setKpTotal] = useState<number | null>(null);
  const [catalog, setCatalog] = useState<CatalogCat[]>([]);
  const [pretest, setPretest] = useState<{ passScore: number; states: Record<string, PretestState> } | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startErr, setStartErr] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SessionConflict | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    const [sesR, knR, catR, preR] = await Promise.allSettled([
      apiFetch<{ sessions: SessionRow[] }>("/api/sessions"),
      apiFetch<{ nodes: { kind: string }[] }>("/api/student/knowledge"),
      apiFetch<{ categories: CatalogCat[] }>("/api/student/catalog"),
      apiFetch<{ passScore: number; states: Record<string, PretestState> }>("/api/student/pretest"),
    ]);
    if (sesR.status === "fulfilled") setSessions(sesR.value.sessions);
    if (knR.status === "fulfilled") setKpTotal(knR.value.nodes.filter((n) => n.kind === "kp").length);
    if (catR.status === "fulfilled") setCatalog(catR.value.categories);
    if (preR.status === "fulfilled") setPretest(preR.value);
    if (sesR.status === "rejected") {
      setLoadError("核心数据加载失败，请重试（不会退出登录）。");
    }
  }, []);

  useEffect(() => {
    if (!me) return;
    setLoading(true);
    load().finally(() => setLoading(false));
  }, [me, load]);

  const activeSession = sessions.find((s) => s.status === "active" || s.status === "paused");
  const completed = useMemo(() => sessions.filter((s) => s.status === "completed"), [sessions]);
  const latestDone = completed.length > 0 ? completed[completed.length - 1] : null;
  const recentReviews = completed.slice(-4).reverse();

  // 唯一下一步任务
  const nextAction: NextAction | null = useMemo(() => {
    if (activeSession) {
      return { key: "resume", label: "继续推演", desc: `上次诊疗进行至 T+${fmtSimTime(activeSession.simMinute)}，点击回到工作台` };
    }
    return {
      key: "start",
      label: "选择病例，开始推演",
      desc: "在下方按疾病分类选择病例：每个病例须先通过 5 题前置知识测试（答对 ≥3 题），方可进入模拟诊疗",
    };
  }, [activeSession]);

  function runNextAction() {
    if (!nextAction) return;
    if (nextAction.key === "resume" && activeSession) router.push(`/student/session/${activeSession.id}`);
    else if (nextAction.key === "debrief" && latestDone) router.push(`/student/session/${latestDone.id}/debrief`);
    // 选病入口就在本页：滚动到病例卡片区
    else if (nextAction.key === "start") {
      document.getElementById("case-pick")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // 病例卡"进入模拟诊疗"（前置测试门禁服务端校验；跨病例冲突弹确认框，绝不静默串会话）
  async function startSession(caseId: string, abandonActive = false) {
    setStartingId(caseId);
    setStartErr(null);
    const r = await requestStartSession(caseId, abandonActive);
    if (r.kind === "ok") {
      router.push(`/student/session/${r.sessionId}`);
      return;
    }
    setStartingId(null);
    if (r.kind === "conflict") setConflict(r.conflict);
    else setStartErr(r.message);
  }

  if (authError) return <PageError message={authError} />;
  if (!me || (loading && sessions.length === 0 && catalog.length === 0)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-navy-900/50" />
      </div>
    );
  }
  if (loadError) {
    return <PageError message={loadError} onRetry={() => { setLoading(true); load().finally(() => setLoading(false)); }} />;
  }

  // 前置测试进度（每病 5 题、答对 ≥passScore 题解锁该病模拟）
  const pretestStates = pretest ? Object.values(pretest.states) : [];
  const pretestPassed = pretestStates.filter((s) => s.passed).length;
  const pretestTotal = pretestStates.length;
  const pretestPct = pretestTotal > 0 ? Math.round((pretestPassed / pretestTotal) * 100) : 0;

  return (
    <AppShell role="student" userName={me.name}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold leading-7 text-text-primary">临床推演</h1>
          <p className="mt-1 text-sm text-text-secondary">《消化病学》· 消化系统疾病 · 虚拟病人临床模拟</p>
        </div>
        <p className="flex items-center gap-2 text-xs text-text-secondary">
          <ShieldAlert className="h-4 w-4" /> 系统仅用于教学模拟，不构成真实诊疗依据
        </p>
      </div>

      {loadError && (
        <p className="mt-4 rounded-md border border-warning/30 bg-warning/5 px-4 py-2 text-xs text-warning">{loadError}</p>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        {/* 左列（2/3）：当前学习任务 + 最近复盘记录 */}
        <div className="space-y-4 lg:col-span-2">
          {/* 1 当前学习任务（含唯一主按钮） */}
          <section className="rounded-lg border border-border bg-surface p-5">
            <p className="text-xs font-medium text-text-secondary">当前学习任务</p>
            <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-lg font-bold text-text-primary">
                  <Target className="h-5 w-5 text-teal-600" />
                  {nextAction?.label ?? "…"}
                </h2>
                <p className="mt-1 text-sm leading-6 text-text-secondary">{nextAction?.desc}</p>
              </div>
              <button
                type="button"
                disabled={!nextAction}
                onClick={runNextAction}
                className="btn-press flex h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-md bg-teal-600 text-sm font-semibold text-white transition hover:bg-teal-600/90 disabled:opacity-50 sm:w-[220px]"
              >
                <PlayCircle className="h-4.5 w-4.5" />
                {nextAction?.key === "resume" ? "继续推演" : nextAction?.key === "start" ? "选择病例" : nextAction?.label ?? "进入"}
              </button>
            </div>
            {/* 最近一次模拟进行中时的次信息 */}
            {activeSession && (
              <p className="mt-3 border-t border-border/70 pt-3 font-mono text-[11px] text-text-secondary">
                进行中会话 {activeSession.id} · 状态 {activeSession.state} · T+{fmtSimTime(activeSession.simMinute)}
              </p>
            )}
          </section>

          {/* 4 最近复盘记录 */}
          <section className="rounded-lg border border-border bg-surface p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <ClipboardCheck className="h-4 w-4 text-navy-700" /> 最近复盘记录
              </h2>
              <button
                type="button"
                onClick={() => router.push("/student/reviews")}
                className="hover-lift flex items-center gap-1 text-xs text-teal-600 hover:underline"
              >
                全部复盘 <ArrowUpRight className="h-3 w-3" />
              </button>
            </div>
            {recentReviews.length === 0 ? (
              <p className="mt-3 text-xs leading-5 text-text-secondary">
                尚无已完成的模拟。完成首次推演后，这里会显示带五维雷达的复盘报告。
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-border/70">
                {recentReviews.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => router.push(`/student/session/${s.id}/debrief`)}
                      className="hover-lift flex w-full items-center gap-3 py-2.5 text-left"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-text-secondary" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-text-primary">
                          复盘报告 · {s.completedAt ? new Date(s.completedAt).toLocaleDateString("zh-CN") : "—"}
                        </span>
                        <span className="mt-0.5 flex items-center gap-2 text-[10px] text-text-secondary">
                          {s.safetyCount > 0 ? (
                            <span className="flex items-center gap-0.5 text-danger">
                              <ShieldAlert className="h-2.5 w-2.5" /> {s.safetyCount} 起安全事件
                            </span>
                          ) : (
                            <span className="text-success">无安全事件</span>
                          )}
                          {s.capScore !== null && <span className="text-warning">封顶 {s.capScore}</span>}
                        </span>
                      </span>
                      <span className={cn(
                        "font-mono text-lg font-bold",
                        (s.finalScore ?? 0) >= 80 ? "text-teal-600" : (s.finalScore ?? 0) >= 60 ? "text-warning" : "text-danger",
                      )}>
                        {s.finalScore ?? "—"}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-text-secondary/50" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* 右列（1/3）：最近一次模拟结果 + 课程学习进度 + 知识图谱入口 */}
        <div className="space-y-4">
          {/* 2 最近一次模拟结果 */}
          <section className="rounded-lg border border-border bg-surface p-5">
            <p className="text-xs font-medium text-text-secondary">最近一次模拟结果</p>
            {latestDone ? (
              <div className="mt-2">
                <p className="flex items-end gap-2">
                  <span className={cn(
                    "font-mono text-[28px] font-bold leading-8",
                    (latestDone.finalScore ?? 0) >= 80 ? "text-teal-600" : (latestDone.finalScore ?? 0) >= 60 ? "text-warning" : "text-danger",
                  )}>
                    {latestDone.finalScore ?? "—"}
                  </span>
                  <span className="pb-1 text-xs text-text-secondary">综合分 / 100</span>
                </p>
                <p className="mt-1.5 flex items-center gap-2 text-[11px] text-text-secondary">
                  {latestDone.safetyCount > 0 ? (
                    <span className="flex items-center gap-0.5 text-danger">
                      <ShieldAlert className="h-3 w-3" /> {latestDone.safetyCount} 起安全事件
                    </span>
                  ) : (
                    <span className="text-success">无安全事件</span>
                  )}
                  <span className="text-slate-300">|</span>
                  {latestDone.completedAt ? new Date(latestDone.completedAt).toLocaleDateString("zh-CN") : ""}
                </p>
                <button
                  type="button"
                  onClick={() => router.push(`/student/session/${latestDone.id}/debrief`)}
                  className="hover-lift btn-press mt-3 flex h-[36px] w-full items-center justify-center gap-1 rounded-md border border-teal-600/40 text-xs font-medium text-teal-600 hover:bg-teal-050"
                >
                  查看五维复盘报告 <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <p className="mt-2 text-xs leading-5 text-text-secondary">尚未完成模拟，首次推演后此处展示综合分与安全结论。</p>
            )}
          </section>

          {/* 3 前置测试进度 */}
          <section className="rounded-lg border border-border bg-surface p-5">
            <p className="text-xs font-medium text-text-secondary">前置测试进度</p>
            {pretest ? (
              <div className="mt-2">
                <p className="flex items-center justify-between text-xs">
                  <span className="text-text-secondary">
                    已通过 {pretestPassed}/{pretestTotal} 个病例测试
                  </span>
                  <span className="font-mono text-text-primary">{pretestPct}%</span>
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-teal-600 transition-all duration-200"
                    style={{ width: `${pretestPct}%` }}
                  />
                </div>
                <p className="mt-2 text-[11px] leading-4 text-text-secondary">
                  每个病例 5 题答对 ≥{pretest.passScore} 题解锁该病模拟 · 可无限重测
                </p>
              </div>
            ) : (
              <p className="mt-2 text-xs text-text-secondary">加载中…</p>
            )}
          </section>

          {/* 5 课程知识图谱轻量入口 */}
          <button
            type="button"
            onClick={() => router.push("/student/knowledge")}
            className="hover-lift btn-press flex w-full items-center gap-3 rounded-lg border border-border bg-surface p-4 text-left"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-navy-900/5 text-navy-700">
              <Network className="h-4.5 w-4.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-text-primary">课程知识图谱</span>
              <span className="block font-mono text-[11px] text-text-secondary">
                {kpTotal !== null ? `${kpTotal} 个知识点` : "加载中…"}
              </span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-text-secondary/50" />
          </button>
        </div>
      </div>

      {/* 选择病例 · 按疾病分类分组（全部已上线可推演病例；每病前置知识测试通过方可进入模拟） */}
      <section id="case-pick" className="mt-8 scroll-mt-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-text-primary">选择病例</h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              按疾病分类选择病例：先完成该病专科前置学习并通过 5 题前置知识测试（答对 ≥{pretest?.passScore ?? 3} 题），再进入模拟诊疗
            </p>
          </div>
          <button type="button" onClick={() => router.push("/student/catalog")}
            className="hover-lift flex items-center gap-1 text-xs text-teal-600 hover:underline">
            按疾病导航逐级浏览 <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
        {startErr && (
          <p className="mt-3 rounded-md border border-danger/30 bg-danger/5 px-4 py-2 text-xs text-danger">{startErr}</p>
        )}
        <div className="mt-4 space-y-6">
          {catalog
            .map((cat) => ({ cat, cases: cat.subs.flatMap((s) => s.cases) }))
            .filter(({ cases }) => cases.length > 0)
            .map(({ cat, cases }) => (
              <div key={cat.id}>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-text-primary">{cat.name}</h3>
                  <span className="font-mono text-[11px] text-text-secondary">{cases.length} 个病例</span>
                </div>
                <div className="mt-2.5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {cases.map((cs) => {
                    const st = pretest?.states[cs.id];
                    const isActiveCase = activeSession?.caseId === cs.id;
                    const canStart = isActiveCase || (st?.passed ?? false);
                    const busy = startingId === cs.id;
                    return (
                      <article key={cs.id} className="flex flex-col rounded-lg border border-border bg-surface p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 text-sm font-bold leading-5 text-text-primary">{cs.title}</p>
                          <span className="shrink-0 font-mono text-[10px] text-text-secondary">{"★".repeat(cs.difficulty)}</span>
                        </div>
                        <p className="mt-1 truncate text-xs text-text-secondary">{cs.disease}</p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {st?.passed ? (
                            <span className="rounded-full bg-teal-050 px-2 py-0.5 text-[10px] font-semibold text-teal-600">
                              前置测试已通过 · 最好 {st.bestScore}/{st.total}
                            </span>
                          ) : st && st.attempts > 0 ? (
                            <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">
                              前置测试未通过 · 最好 {st.bestScore}/{st.total}
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                              前置测试未开始
                            </span>
                          )}
                        </div>
                        <div className="mt-3 flex items-center gap-2 border-t border-border/70 pt-3">
                          <button type="button" onClick={() => router.push(`/student/cases/${cs.id}`)}
                            className="hover-lift btn-press flex h-[32px] flex-1 items-center justify-center gap-1 rounded-md border border-navy-900/15 text-xs font-medium text-navy-900 hover:bg-navy-900/5">
                            病例学习与前置测试
                          </button>
                          <button type="button" disabled={!canStart || busy}
                            onClick={() => (isActiveCase ? router.push(`/student/session/${activeSession!.id}`) : void startSession(cs.id))}
                            title={!canStart ? "请先通过该病前置知识测试" : undefined}
                            className="btn-press flex h-[32px] flex-1 items-center justify-center gap-1 rounded-md bg-teal-600 text-xs font-semibold text-white hover:bg-teal-600/90 disabled:cursor-not-allowed disabled:opacity-40">
                            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
                            {isActiveCase ? "继续推演" : "进入模拟诊疗"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          {catalog.length === 0 && !loadError && (
            <p className="rounded-lg border border-dashed border-border bg-surface px-6 py-8 text-center text-xs text-text-secondary">
              病例加载中…
            </p>
          )}
        </div>
      </section>
      {conflict && (
        <ActiveSessionDialog
          conflict={conflict}
          busy={startingId !== null}
          onResume={() => router.push(`/student/session/${conflict.activeSessionId}`)}
          onAbandon={() => { const c = conflict; setConflict(null); void startSession(c.caseId, true); }}
          onClose={() => setConflict(null)}
        />
      )}
    </AppShell>
  );
}
