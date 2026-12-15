"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, GraduationCap, Loader2, Network, PlayCircle, UserRound, XCircle } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { CaseBreadcrumb } from "@/components/case-breadcrumb";
import { PageError } from "@/components/page-error";
import { ActiveSessionDialog } from "@/components/active-session-dialog";
import { apiFetch } from "@/lib/client/api";
import { requestStartSession, type SessionConflict } from "@/lib/client/start-session";
import { useRequireRole } from "@/lib/client/use-auth";
import type { KnowledgeNode } from "@/lib/domain/types";
import { KnowledgeGraphView, kgFromDomain } from "@/components/knowledge/knowledge-graph-view";
import { KnowledgeAssistant, type AssistantTopic } from "@/components/knowledge/assistant-panel";
import { cn } from "@/lib/utils";

interface CaseNavPathDto { system: string; category: string; categoryId: string; sub: string; subCode: string; crumb: string }
interface CaseProfile {
  id: string; title: string; disease: string; difficulty: number; summary: string;
  playable: boolean; publishedVersion: string; path?: CaseNavPathDto | null;
  identity: { name: string; age: number; sex: string; occupation: string; chiefComplaint: string };
}
interface PrelearningDto {
  caseId: string; diseaseName: string; intro: string;
  cards: { title: string; body: string }[];
}
interface Detail { case: CaseProfile; knowledge: KnowledgeNode[]; prelearning: PrelearningDto | null }

/** 前置知识测试（正式计分 · 硬门禁）：GET 取题不含答案，POST 判分并记最好成绩 */
interface PretestQuestion { id: string; stem: string; options: string[] }
interface PretestInfo {
  caseId: string; diseaseName: string; passScore: number; total: number;
  bestScore: number | null; passed: boolean; attempts: number; lastScore: number | null;
  questions: PretestQuestion[];
}
interface PretestResult {
  score: number; total: number; passScore: number; passed: boolean; bestScore: number; attempts: number;
  detail: { id: string; correct: boolean; answerIndex: number; explanation: string }[];
}

const TAG_STYLE: Record<string, string> = {
  重点: "bg-navy/5 text-navy",
  考点: "bg-medteal-soft/60 text-medteal",
  难点: "bg-amber-50 text-amber-med",
  课程思政: "bg-rose-50 text-rose-700",
};

export default function StudentCasePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { me, authError } = useRequireRole("student");
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [topic, setTopic] = useState<AssistantTopic | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SessionConflict | null>(null);
  // 前置知识测试状态机：questions（不含答案）→ 作答 → 提交判分（result）→ 可重测
  const [pretest, setPretest] = useState<PretestInfo | null>(null);
  const [pretestErr, setPretestErr] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<PretestResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadPretest = useCallback(async () => {
    try {
      setPretestErr(null);
      setPretest(await apiFetch<PretestInfo>(`/api/student/pretest/${params.id}`));
    } catch {
      // 未登记前置测试的病例返回 404，按无测试处理（不渲染测试区）
      setPretest(null);
    }
  }, [params.id]);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await apiFetch<Detail>(`/api/student/cases/${params.id}`));
      await loadPretest();
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载失败");
    }
  }, [params.id, loadPretest]);

  // 提交前置知识测试
  const submitPretest = useCallback(async () => {
    if (!pretest || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<PretestResult>(`/api/student/pretest/${params.id}`, {
        method: "POST",
        body: JSON.stringify({ answers }),
      });
      setResult(res);
      // 同步本地通过状态（通过后立即解锁"进入模拟诊疗"）
      setPretest((p) => (p ? { ...p, passed: p.passed || res.passed, bestScore: res.bestScore, attempts: res.attempts } : p));
    } catch (e) {
      setPretestErr(e instanceof Error ? e.message : "提交失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }, [pretest, submitting, answers, params.id]);

  // 重新测试：清空作答与结果（最好成绩已在服务端保留）
  const retryPretest = useCallback(() => {
    setAnswers({});
    setResult(null);
    setPretestErr(null);
  }, []);

  // 进入模拟诊疗（硬门禁：本病前置知识测试通过后方可进入，服务端二次校验；
  // 跨病例有进行中会话时弹确认框，由学生选择继续旧推演或放弃后开始新病例）
  const start = useCallback(async (caseId: string, abandonActive = false) => {
    setStarting(true);
    setStartError(null);
    const r = await requestStartSession(caseId, abandonActive);
    if (r.kind === "ok") {
      router.push(`/student/session/${r.sessionId}`);
      return;
    }
    setStarting(false);
    if (r.kind === "conflict") setConflict(r.conflict);
    else setStartError(r.message);
  }, [router]);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  const kgNodes = useMemo(() => (data ? kgFromDomain(data.knowledge) : []), [data]);

  // 按类目分组知识点：子树根直属知识点归为第一组，其余按所属类目分组
  const groups = useMemo(() => {
    if (!data || data.knowledge.length === 0) return [];
    const nodes = data.knowledge;
    const root = nodes.reduce((a, b) => (a.level < b.level ? a : b));
    const out: { cat: KnowledgeNode; points: KnowledgeNode[] }[] = [];
    const rootPoints = nodes.filter((n) => n.kind === "point" && n.parent === root.code);
    if (rootPoints.length > 0) out.push({ cat: { ...root, title: `${root.title} · 核心知识` }, points: rootPoints });
    const cats = nodes
      .filter((n) => n.kind === "category")
      .sort((a, b) => a.code.localeCompare(b.code));
    for (const cat of cats) {
      const points = nodes.filter((n) => n.kind === "point" && n.parent === cat.code);
      if (points.length > 0) out.push({ cat, points });
    }
    return out;
  }, [data]);

  if (authError) {
    return <PageError message={authError} onRetry={() => window.location.reload()} />;
  }
  if (error) {
    return <PageError message={error} onRetry={() => void load()} backHref="/student" backLabel="返回课程工作台" />;
  }
  if (!me || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-clinical-bg">
        <Loader2 className="h-6 w-6 animate-spin text-navy/50" />
      </div>
    );
  }
  const c = data.case;
  const rootCode = data.knowledge.length > 0
    ? data.knowledge.reduce((a, b) => (a.level < b.level ? a : b)).code
    : null;

  return (
    <AppShell role="student" userName={me.name}>
      <div>
        <div className="reveal flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-4">
            <button onClick={() => router.push("/student/cases")}
              className="flex items-center gap-1 text-sm text-text-secondary hover:text-text-primary">
              <ArrowLeft className="h-4 w-4" /> 返回病例库
            </button>
            <button onClick={() => router.push("/student/catalog")}
              className="flex items-center gap-1 text-sm text-medteal hover:underline">
              按疾病导航切换其他病例
            </button>
          </div>
          {/* 疾病导航面包屑（消化系统疾病 / 一级分类 / 亚类 / 病例短名） */}
          {c.path && <CaseBreadcrumb path={c.path} />}
        </div>

        {/* 病例资料 */}
        <section className="reveal reveal-1 mt-4 rounded-xl border border-navy/10 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-6 py-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-navy/5 px-2.5 py-0.5 text-xs font-medium text-navy">已发布 · {c.publishedVersion}</span>
              <span className="font-mono text-xs text-slate-400">难度 {"★".repeat(c.difficulty)}</span>
            </div>
            <h1 className="mt-2 text-2xl font-bold text-navy">{c.title}</h1>
            <p className="mt-1 text-sm text-slate-500">{c.disease}</p>
          </div>
          <div className="grid gap-5 px-6 py-5 sm:grid-cols-[auto_1fr]">
            <div className="flex items-start gap-3 rounded-lg bg-clinical-bg p-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy text-white">
                <UserRound className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-navy">
                  {c.identity.name} · {c.identity.sex} · <span className="font-mono">{c.identity.age}</span> 岁
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{c.identity.occupation}</p>
                <p className="mt-2 text-xs leading-5 text-slate-600">
                  <span className="data-label text-slate-400">主诉</span>
                  <br />{c.identity.chiefComplaint}
                </p>
              </div>
            </div>
            <p className="text-sm leading-7 text-slate-600">{c.summary}</p>
          </div>
        </section>

        {/* 疾病专科前置学习（方案 B 第二层）：推演前建议掌握 */}
        {data.prelearning && (
          <section className="reveal reveal-2 mt-6 overflow-hidden rounded-xl border border-medteal/25 bg-medteal-soft/30 shadow-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-medteal/15 px-6 py-4">
              <span className="flex items-center gap-2 text-base font-bold text-navy">
                <GraduationCap className="h-5 w-5 text-medteal" />
                推演前建议掌握 · {data.prelearning.diseaseName}
              </span>
              <span className="text-xs text-slate-500">{data.prelearning.intro}</span>
            </div>

            {/* 专科学习卡 */}
            <div className="grid gap-4 px-6 py-5 md:grid-cols-2">
              {data.prelearning.cards.map((card) => (
                <article key={card.title} className="rounded-lg border border-navy/10 bg-white p-4">
                  <h3 className="text-sm font-bold text-navy">{card.title}</h3>
                  <p className="mt-1.5 text-xs leading-6 text-slate-600">{card.body}</p>
                </article>
              ))}
            </div>

            {/* 前置知识测试（正式计分 · 硬门禁：答对 ≥ passScore 方可进入本病模拟诊疗） */}
            {pretest && (
              <div className="border-t border-medteal/15 px-6 py-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="text-sm font-semibold text-navy">
                    前置知识测试 · {pretest.total} 题（答对 ≥ {pretest.passScore} 题通过）
                  </p>
                  {pretest.passed ? (
                    <span className="rounded-full bg-medteal-soft/70 px-2.5 py-0.5 text-[11px] font-semibold text-medteal">
                      已通过 · 最好 {pretest.bestScore}/{pretest.total}
                    </span>
                  ) : pretest.attempts > 0 ? (
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-med">
                      未通过 · 最好 {pretest.bestScore}/{pretest.total} · 可重测
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
                      未开始 · 通过后方可进入模拟诊疗
                    </span>
                  )}
                </div>

                {/* 提交后成绩横幅 */}
                {result && (
                  <div className={cn("mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3",
                    result.passed ? "border-medteal/30 bg-medteal-soft/50" : "border-amber-200 bg-amber-50")}>
                    <p className={cn("flex items-center gap-2 text-sm font-semibold", result.passed ? "text-medteal" : "text-amber-med")}>
                      {result.passed ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                      本次得分 <span className="font-mono">{result.score}/{result.total}</span>
                      {result.passed ? " · 测试通过，已解锁本病模拟诊疗" : ` · 未通过（需 ≥ ${result.passScore} 题），请复习后重测`}
                    </p>
                    <button type="button" onClick={retryPretest}
                      className="rounded-md border border-navy/15 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-50">
                      重新测试
                    </button>
                  </div>
                )}

                <div className="mt-3 space-y-4">
                  {pretest.questions.map((q, qi) => {
                    const detail = result?.detail.find((d) => d.id === q.id);
                    const pick = answers[q.id];
                    return (
                      <div key={q.id} className="rounded-lg border border-navy/10 bg-white p-4">
                        <p className="text-sm font-medium text-navy">
                          <span className="mr-2 text-slate-400">{qi + 1}.</span>{q.stem}
                        </p>
                        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                          {q.options.map((opt, oi) => {
                            const isAnswer = detail ? detail.answerIndex === oi : false;
                            const chosen = pick === oi;
                            return (
                              <button key={oi} type="button" disabled={!!result}
                                onClick={() => setAnswers((p) => ({ ...p, [q.id]: oi }))}
                                className={cn("rounded-md border px-3 py-2 text-left text-xs transition",
                                  result && isAnswer && "border-medteal/50 bg-medteal-soft/60 text-medteal",
                                  result && chosen && !isAnswer && "border-danger-med/40 bg-red-50 text-danger-med",
                                  result && !isAnswer && !chosen && "border-slate-200 text-slate-400",
                                  !result && chosen && "border-medteal/60 bg-medteal-soft/50 text-navy",
                                  !result && !chosen && "border-slate-200 hover:border-navy/40 hover:bg-slate-50",
                                )}>
                                <span className="mr-1.5 font-mono">{String.fromCharCode(65 + oi)}.</span>{opt}
                              </button>
                            );
                          })}
                        </div>
                        {detail && (
                          <p className={cn("mt-2 flex items-start gap-1.5 text-xs leading-5", detail.correct ? "text-medteal" : "text-amber-med")}>
                            {detail.correct
                              ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                            {detail.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {!result && (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button type="button" onClick={() => void submitPretest()}
                      disabled={submitting || Object.keys(answers).length < pretest.total}
                      className="btn-press flex h-[38px] items-center gap-2 rounded-md bg-navy px-5 text-sm font-semibold text-white hover:bg-navy/90 disabled:opacity-40">
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      提交测试
                    </button>
                    {Object.keys(answers).length < pretest.total && (
                      <span className="text-xs text-slate-400">已作答 {Object.keys(answers).length}/{pretest.total} 题，全部作答后提交</span>
                    )}
                  </div>
                )}
                {pretestErr && <p className="mt-2 text-xs text-danger-med">{pretestErr}</p>}
              </div>
            )}

            {/* 进入模拟诊疗（硬门禁：本病前置知识测试通过才解锁） */}
            {c.playable && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-medteal/15 px-6 py-4">
                <p className="text-xs text-slate-500">
                  {pretest && !pretest.passed
                    ? `通过本病前置知识测试（≥ ${pretest.passScore}/${pretest.total} 题）后解锁模拟诊疗。`
                    : pretest?.passed
                      ? "本病前置知识测试已通过，可进入该病例的模拟诊疗，检验五环节临床思维。"
                      : "进入该病例的模拟诊疗，检验五环节临床思维（前置测试门禁由服务端校验）。"}
                </p>
                <div className="flex items-center gap-2">
                  <button onClick={() => void start(c.id)} disabled={starting || (!!pretest && !pretest.passed)}
                    title={pretest && !pretest.passed ? "请先通过本病前置知识测试" : undefined}
                    className="btn-press flex h-[40px] items-center gap-2 rounded-md bg-medteal px-5 text-sm font-semibold text-white hover:bg-medteal/90 disabled:opacity-50">
                    {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
                    进入模拟诊疗 <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
            {startError && <p className="px-6 pb-4 text-xs text-danger-med">{startError}</p>}
          </section>
        )}

        {/* 知识图谱（可视化） */}
        <section className="reveal reveal-2 mt-6">
          <div className="flex items-center gap-2">
            <Network className="h-5 w-5 text-medteal" />
            <h2 className="text-lg font-bold text-navy">本病课程知识图谱</h2>
            <span className="text-xs text-slate-400">{data.knowledge.filter((n) => n.kind === "point").length} 个知识点</span>
          </div>
          {rootCode && (
            <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
              <div className="min-w-0">
                <KnowledgeGraphView
                  nodes={kgNodes}
                  courseName={c.disease}
                  onAsk={(question, node) => setTopic({ question, title: node.path, nodeCode: node.id })}
                />
                <p className="mt-2 text-[11px] text-slate-400">
                  点击分类下钻 · 点击中心返回上一级 · 点击知识点由右侧 AI 助教讲解
                </p>
              </div>
              <KnowledgeAssistant topic={topic} className="h-[520px]" />
            </div>
          )}
          {groups.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-400">
              该病例的知识图谱整理中。
            </p>
          ) : (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {groups.map(({ cat, points }) => (
                <div key={cat.code} className="rounded-xl border border-navy/10 bg-white shadow-sm">
                  <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3">
                    <BookOpen className="h-4 w-4 text-navy" />
                    <h3 className="text-sm font-semibold text-navy">{cat.title}</h3>
                    <span className="ml-auto font-mono text-[10px] text-slate-300">{cat.code}</span>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {points.map((p) => (
                      <li key={p.code} className="px-5 py-3">
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-navy-deep">
                          {p.title}
                          {p.type && <span className="text-[10px] font-normal text-slate-400">{p.type}</span>}
                          {p.tags.map((t) => (
                            <span key={t} className={cn("rounded-full px-1.5 py-0.5 text-[10px]", TAG_STYLE[t] ?? "bg-slate-100 text-slate-500")}>
                              {t}
                            </span>
                          ))}
                        </p>
                        {p.content && <p className="mt-1 text-xs leading-5 text-slate-500">{p.content}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      {conflict && (
        <ActiveSessionDialog
          conflict={conflict}
          busy={starting}
          onResume={() => router.push(`/student/session/${conflict.activeSessionId}`)}
          onAbandon={() => { const c = conflict; setConflict(null); void start(c.caseId, true); }}
          onClose={() => setConflict(null)}
        />
      )}
    </AppShell>
  );
}
