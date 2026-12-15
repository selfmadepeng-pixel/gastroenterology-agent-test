"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, BadgeCheck, ChevronDown, ChevronRight, CircleAlert, CircleCheck, CircleX,
  ClipboardCheck, GitCompareArrows, History, Loader2, PencilLine, RefreshCw,
  Rocket, RotateCcw, ShieldAlert, ShieldX, Undo2,
} from "lucide-react";
import { TeacherShell } from "@/components/teacher-nav";
import { PageError } from "@/components/page-error";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import type { CaseTemplate, PublishConflict, VersionEvent } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

interface PublishCheck { id: string; name: string; passed: boolean; detail: string }
interface Detail { case: CaseTemplate; playable: boolean; publishChecks: PublishCheck[] }

// ---------- 发布前预检报告（GET /api/teacher/cases/[id]/preflight） ----------
type PfLevel = "blocker" | "warning" | "pass";
interface PfIssue {
  id: string; title: string; category: string; categoryTitle: string;
  level: "blocker" | "warning"; reason: string; location: string; suggestion: string;
}
interface PfCheck {
  id: string; title: string; category: string; categoryTitle: string;
  level: PfLevel; detail: string; issue: PfIssue | null;
}
interface PfReport {
  caseId: string; caseTitle: string; targetVersionId: string | null; generatedAt: string;
  verdict: "ready" | "confirm" | "blocked";
  blockers: number; warnings: number; passes: number;
  checks: PfCheck[];
  categories: { category: string; title: string; blockers: number; warnings: number; passes: number; level: PfLevel }[];
  publishRules: { id: string; label: string; violated: boolean; sourceCategory: string }[];
}

const STATUS_LABEL: Record<string, string> = {
  published: "已发布", blocked: "发布阻断", validated: "已校验", draft: "草稿", archived: "已归档",
};

const EVENT_LABEL: Record<VersionEvent["action"], string> = {
  create: "创建版本", edit: "编辑资料", publish: "发布", unpublish: "撤回发布",
  archive: "归档", restore: "恢复为草稿", duplicate: "复制派生", resolve_conflict: "确认冲突",
};

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", { hour12: false });
}

export default function CaseDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { me, authError } = useRequireRole("teacher");
  const [data, setData] = useState<Detail | null>(null);
  const [preflight, setPreflight] = useState<PfReport | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showEdit, setShowEdit] = useState(false);

  const loadPreflight = useCallback(async () => {
    setPreflightLoading(true);
    setPreflightError(null);
    try {
      const res = await apiFetch<{ report: PfReport }>(`/api/teacher/cases/${params.id}/preflight`);
      setPreflight(res.report);
    } catch (e) {
      setPreflightError(e instanceof Error ? e.message : "预检报告加载失败");
    } finally {
      setPreflightLoading(false);
    }
  }, [params.id]);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await apiFetch<Detail>(`/api/teacher/cases/${params.id}`));
      void loadPreflight();
    } catch (e) {
      setError(e instanceof Error ? e.message : "病例详情加载失败");
    }
  }, [params.id, loadPreflight]);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  async function resolveConflict(versionId: string, conflict: PublishConflict, resolution: string) {
    setResolving(conflict.id);
    setToast(null);
    try {
      const res = await apiFetch<{ resolved: boolean; published: boolean; failedChecks?: PublishCheck[] }>(
        `/api/teacher/cases/${params.id}/resolve-conflict`,
        { method: "POST", body: JSON.stringify({ versionId, conflictId: conflict.id, resolution }) },
      );
      setToast(
        res.published
          ? "全部冲突已确认，发布检查通过，版本已自动发布。"
          : res.failedChecks && res.failedChecks.length > 0
            ? `冲突已全部确认，但发布检查未通过：${res.failedChecks.map((x) => x.name).join("、")}。版本已转为已校验。`
            : "冲突已确认并留痕。",
      );
      await load();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "操作失败");
    } finally {
      setResolving(null);
    }
  }

  async function publishVersion(versionId: string) {
    setPublishing(versionId);
    setToast(null);
    try {
      await apiFetch<{ published: boolean }>(`/api/teacher/cases/${params.id}/publish`, {
        method: "POST", body: JSON.stringify({ versionId }),
      });
      setToast("发布前检查全部通过，版本已发布，学生端病例库同步可见。");
      await load();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "发布失败");
    } finally {
      setPublishing(null);
    }
  }

  async function versionAction(key: string, path: string, versionId: string, okMsg: string) {
    setActing(key);
    setToast(null);
    try {
      await apiFetch(`/api/teacher/cases/${params.id}/${path}`, {
        method: "POST", body: JSON.stringify({ versionId }),
      });
      setToast(okMsg);
      await load();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "操作失败");
    } finally {
      setActing(null);
    }
  }

  if (authError) {
    return <PageError message={authError} onRetry={() => window.location.reload()} />;
  }
  if (error && !data) {
    return <PageError message={error} onRetry={() => void load()} backHref="/teacher/cases" backLabel="返回病例库" />;
  }
  if (!me || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-clinical-bg">
        <Loader2 className="h-6 w-6 animate-spin text-navy/50" />
      </div>
    );
  }
  const c = data.case;
  const hasEditable = c.versions.some((v) => v.status === "draft" || v.status === "blocked" || v.status === "validated");

  return (
    <TeacherShell userName={me.name}>
      <button onClick={() => router.push("/teacher/cases")}
        className="flex items-center gap-1 text-sm text-slate-500 hover:text-navy">
        <ArrowLeft className="h-4 w-4" /> 返回病例库
      </button>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-navy">{c.title}</h1>
        <span className="rounded-full bg-navy/5 px-2.5 py-0.5 text-xs text-navy">{c.disease}</span>
        <span className="font-mono text-xs text-slate-400">难度 {"★".repeat(c.difficulty)}</span>
        <span className={cn(
          "rounded-full px-2.5 py-0.5 text-xs font-medium",
          data.playable ? "bg-medteal-soft/60 text-medteal" : "bg-slate-100 text-slate-500",
        )}>
          {data.playable ? "可模拟诊疗" : "不可模拟"}
        </span>
        {hasEditable && (
          <Button size="sm" variant="outline" onClick={() => setShowEdit(true)}
            className="ml-auto border-navy/20 text-navy hover:bg-navy/5">
            <PencilLine className="mr-1 h-3.5 w-3.5" /> 编辑病例资料
          </Button>
        )}
      </div>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">{c.summary}</p>
      {toast && (
        <p className="mt-3 rounded-lg border border-medteal/30 bg-medteal-soft/40 px-3 py-2 text-sm text-medteal" role="status">{toast}</p>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        {/* 发布前检查 */}
        <section className="rounded-xl border border-navy/10 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-navy">发布前检查</h3>
          </div>
          <ul className="divide-y divide-slate-100">
            {data.publishChecks.map((chk) => (
              <li key={chk.id} className="flex items-start gap-3 px-5 py-3.5">
                {chk.passed
                  ? <CircleCheck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-medteal" />
                  : <CircleX className="mt-0.5 h-4.5 w-4.5 shrink-0 text-danger-med" />}
                <div>
                  <p className={cn("text-sm font-medium", chk.passed ? "text-navy-deep" : "text-danger-med")}>{chk.name}</p>
                  <p className="mt-0.5 text-xs leading-5 text-slate-500">{chk.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* 版本与冲突 */}
        <section className="space-y-4">
          {c.versions.map((v) => (
            <div key={v.id} className={cn(
              "rounded-xl border bg-white shadow-sm",
              v.conflicts.some((x) => !x.resolution) ? "border-danger-med/25" : "border-navy/10",
            )}>
              <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3.5">
                <GitCompareArrows className="h-4 w-4 text-navy" />
                <span className="font-mono text-sm font-semibold text-navy">{v.version}</span>
                <span className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-medium",
                  v.status === "published" ? "bg-medteal-soft/60 text-medteal"
                    : v.status === "blocked" ? "bg-red-50 text-danger-med"
                    : "bg-slate-100 text-slate-500",
                )}>
                  {STATUS_LABEL[v.status] ?? v.status}
                </span>
                <span className="ml-auto text-[11px] text-slate-400">
                  {v.publishedAt ? `发布于 ${new Date(v.publishedAt).toLocaleDateString("zh-CN")}` : `创建于 ${new Date(v.createdAt).toLocaleDateString("zh-CN")}`}
                </span>
              </div>
              {v.conflicts.length === 0 ? (
                <p className="flex items-center gap-2 px-5 py-4 text-xs text-slate-400">
                  <BadgeCheck className="h-4 w-4 text-medteal" /> 无数据冲突
                </p>
              ) : null}
              {(v.status === "draft" || v.status === "validated") && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3.5">
                  <Button size="sm"
                    disabled={publishing !== null || acting !== null}
                    onClick={() => void publishVersion(v.id)}
                    className="bg-navy text-white hover:bg-navy/90">
                    {publishing === v.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Rocket className="mr-1 h-3.5 w-3.5" />}
                    发布该版本（自动跑发布前检查）
                  </Button>
                  <Button size="sm" variant="outline"
                    disabled={publishing !== null || acting !== null}
                    onClick={() => void versionAction(`arc-${v.id}`, "archive", v.id, `${v.version} 已归档`)}
                    className="border-slate-200 text-slate-500 hover:border-danger-med/40 hover:text-danger-med">
                    {acting === `arc-${v.id}` ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                    归档
                  </Button>
                </div>
              )}
              {v.status === "published" && (
                <div className="border-t border-slate-100 px-5 py-3.5">
                  <Button size="sm" variant="outline"
                    disabled={acting !== null}
                    onClick={() => void versionAction(`unpub-${v.id}`, "unpublish", v.id, `${v.version} 已撤回发布，学生端不再可见`)}
                    className="border-amber-med/30 text-amber-med hover:bg-amber-50">
                    {acting === `unpub-${v.id}` ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Undo2 className="mr-1 h-3.5 w-3.5" />}
                    撤回发布（回到已校验）
                  </Button>
                </div>
              )}
              {v.status === "archived" && (
                <div className="border-t border-slate-100 px-5 py-3.5">
                  <Button size="sm" variant="outline"
                    disabled={acting !== null}
                    onClick={() => void versionAction(`rst-${v.id}`, "restore", v.id, `${v.version} 已恢复为草稿`)}
                    className="border-medteal/30 text-medteal hover:bg-medteal-soft/40">
                    {acting === `rst-${v.id}` ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1 h-3.5 w-3.5" />}
                    恢复为草稿
                  </Button>
                </div>
              )}
              {v.conflicts.length === 0 ? null : (
                <ul className="divide-y divide-slate-100">
                  {v.conflicts.map((cf) => (
                    <li key={cf.id} className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className={cn("h-4 w-4", cf.resolution ? "text-slate-300" : "text-danger-med")} />
                        <p className="text-sm font-semibold text-navy-deep">{cf.title}</p>
                        {cf.resolution && (
                          <span className="rounded-full bg-medteal-soft/60 px-2 py-0.5 text-[10px] text-medteal">已确认</span>
                        )}
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        {[cf.sourceA, cf.sourceB].map((src, i) => (
                          <div key={i} className="rounded-lg border border-slate-200 bg-clinical-bg/60 p-2.5">
                            <p className="data-label text-slate-400">{src.label}</p>
                            <p className="mt-1 font-mono text-sm font-semibold text-navy">{src.value}</p>
                          </div>
                        ))}
                      </div>
                      {cf.resolution ? (
                        <p className="mt-2 text-xs text-slate-500">
                          canonical：<span className="font-mono font-semibold text-navy">{cf.resolution}</span>
                          <span className="ml-2 text-slate-400">由 {cf.resolvedBy} 于 {cf.resolvedAt ? fmtTime(cf.resolvedAt) : ""} 确认</span>
                        </p>
                      ) : (
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {[cf.sourceA, cf.sourceB].map((src, i) => (
                            <Button key={i} size="sm" variant="outline"
                              disabled={resolving !== null}
                              onClick={() => void resolveConflict(v.id, cf, src.value)}
                              className="border-danger-med/30 text-danger-med hover:bg-red-50">
                              {resolving === cf.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                              以「{src.label}：{src.value}」为准
                            </Button>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {v.history && v.history.length > 0 && (
                <div className="border-t border-slate-100 px-5 py-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    <History className="h-3.5 w-3.5" /> 操作留痕
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {[...v.history].reverse().map((h, i) => (
                      <li key={i} className="flex items-baseline gap-2 text-xs">
                        <span className="font-mono text-[11px] text-slate-400">{fmtTime(h.at)}</span>
                        <span className="font-medium text-navy">{EVENT_LABEL[h.action] ?? h.action}</span>
                        <span className="text-slate-400">{h.actor}</span>
                        {h.detail && <span className="flex-1 truncate text-slate-500" title={h.detail}>{h.detail}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))}
        </section>
      </div>

      {/* 完整预检报告（八大类 / 三级结果 / 六要素） */}
      <PreflightPanel report={preflight} loading={preflightLoading} error={preflightError} onRefresh={() => void loadPreflight()} />

      {showEdit && (
        <EditCaseDialog
          caseData={c}
          onClose={() => setShowEdit(false)}
          onSaved={(msg) => { setShowEdit(false); setToast(msg); void load(); }}
        />
      )}
    </TeacherShell>
  );
}

// ============================================================
// 发布前预检报告面板：八大类分组 + 三级结果 + 问题六要素 + 发布阻断规则判定
// ============================================================
const LEVEL_META: Record<PfLevel, { label: string; cls: string; icon: typeof CircleCheck }> = {
  blocker: { label: "阻断", cls: "bg-red-50 text-danger-med border-danger-med/30", icon: ShieldX },
  warning: { label: "警告", cls: "bg-amber-50 text-amber-med border-amber-med/30", icon: AlertTriangle },
  pass: { label: "通过", cls: "bg-medteal-soft/60 text-medteal border-medteal/30", icon: CircleCheck },
};

const VERDICT_META: Record<PfReport["verdict"], { label: string; desc: string; cls: string }> = {
  ready: { label: "预检通过 · 可发布", desc: "八大类检查全部通过，无阻断项与警告项。", cls: "border-medteal/30 bg-medteal-soft/40 text-medteal" },
  confirm: { label: "预检警告 · 确认后可发布", desc: "存在警告项：发布不阻断，但建议逐条确认后再发布。", cls: "border-amber-med/30 bg-amber-50 text-amber-med" },
  blocked: { label: "预检阻断 · 禁止发布", desc: "存在阻断错误，命中发布阻断规则，修复前不得发布。", cls: "border-danger-med/30 bg-red-50 text-danger-med" },
};

function PreflightPanel({ report, loading, error, onRefresh }: {
  report: PfReport | null; loading: boolean; error: string | null; onRefresh: () => void;
}) {
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({});
  const [openIssues, setOpenIssues] = useState<Record<string, boolean>>({});

  const toggleCat = (k: string) => setOpenCats((m) => ({ ...m, [k]: !(m[k] ?? true) }));
  const toggleIssue = (k: string) => setOpenIssues((m) => ({ ...m, [k]: !m[k] }));

  return (
    <section className="mt-6 rounded-xl border border-navy/10 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3.5">
        <ClipboardCheck className="h-4 w-4 text-navy" />
        <h3 className="text-sm font-semibold text-navy">发布前完整预检报告</h3>
        <span className="text-[11px] text-slate-400">八大类 · 三级结果 · 问题六要素</span>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="ml-auto flex items-center gap-1 rounded-md border border-navy/15 px-2 py-1 text-xs text-navy hover:bg-navy/5 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          重新预检
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-5 py-4 text-sm text-danger-med" role="alert">
          <CircleAlert className="h-4 w-4 shrink-0" /> {error}
          <button onClick={onRefresh} className="ml-2 rounded-md border border-danger-med/30 px-2 py-0.5 text-xs hover:bg-red-50">重试</button>
        </div>
      )}

      {!error && !report && loading && (
        <p className="flex items-center gap-2 px-5 py-6 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> 正在执行八大类预检……
        </p>
      )}

      {report && (
        <div className="px-5 py-4">
          {/* 判定横幅 + 计数 */}
          <div className={cn("flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3", VERDICT_META[report.verdict].cls)} role="status">
            {report.verdict === "blocked" ? <ShieldX className="h-5 w-5" /> : report.verdict === "confirm" ? <AlertTriangle className="h-5 w-5" /> : <CircleCheck className="h-5 w-5" />}
            <div>
              <p className="text-sm font-semibold">{VERDICT_META[report.verdict].label}</p>
              <p className="text-xs opacity-80">{VERDICT_META[report.verdict].desc}</p>
            </div>
            <div className="ml-auto flex items-center gap-3 font-mono text-xs">
              <span className="text-danger-med">阻断 {report.blockers}</span>
              <span className="text-amber-med">警告 {report.warnings}</span>
              <span className="text-medteal">通过 {report.passes}</span>
            </div>
          </div>

          {/* 发布阻断规则（七条） */}
          <div className="mt-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">发布阻断规则（任一命中即禁止发布）</p>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {report.publishRules.map((r) => (
                <li key={r.id} className={cn(
                  "flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs",
                  r.violated ? "border-danger-med/30 bg-red-50 text-danger-med" : "border-slate-150 border-slate-200 bg-clinical-bg/50 text-slate-500",
                )}>
                  {r.violated ? <CircleX className="h-3.5 w-3.5 shrink-0" /> : <CircleCheck className="h-3.5 w-3.5 shrink-0 text-medteal" />}
                  {r.label}{r.violated ? "（已命中）" : ""}
                </li>
              ))}
            </ul>
          </div>

          {/* 八大类分组 */}
          <div className="mt-4 space-y-2.5">
            {report.categories.map((cat) => {
              const open = openCats[cat.category] ?? true;
              const list = report.checks.filter((x) => x.category === cat.category);
              const meta = LEVEL_META[cat.level];
              return (
                <div key={cat.category} className="overflow-hidden rounded-lg border border-slate-200">
                  <button
                    onClick={() => toggleCat(cat.category)}
                    aria-expanded={open}
                    className="flex w-full items-center gap-2.5 bg-clinical-bg/60 px-4 py-2.5 text-left hover:bg-clinical-bg"
                  >
                    {open ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
                    <span className="text-sm font-semibold text-navy">{cat.title}</span>
                    <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-medium", meta.cls)}>{meta.label}</span>
                    <span className="ml-auto font-mono text-[11px] text-slate-400">
                      阻断 {cat.blockers} / 警告 {cat.warnings} / 通过 {cat.passes}
                    </span>
                  </button>
                  {open && (
                    <ul className="divide-y divide-slate-100">
                      {list.map((chk) => {
                        const lm = LEVEL_META[chk.level];
                        const Icon = lm.icon;
                        const issueOpen = chk.issue ? (openIssues[chk.id] ?? false) : false;
                        return (
                          <li key={chk.id} className="px-4 py-3">
                            <div className="flex items-start gap-2.5">
                              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", chk.level === "blocker" ? "text-danger-med" : chk.level === "warning" ? "text-amber-med" : "text-medteal")} />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className={cn("text-sm font-medium", chk.level === "blocker" ? "text-danger-med" : "text-navy-deep")}>{chk.title}</p>
                                  <span className={cn("rounded-full border px-1.5 py-px text-[10px]", lm.cls)}>{lm.label}</span>
                                </div>
                                <p className="mt-0.5 text-xs leading-5 text-slate-500">{chk.detail}</p>
                                {chk.issue && (
                                  <div className="mt-1.5">
                                    <button
                                      onClick={() => toggleIssue(chk.id)}
                                      aria-expanded={issueOpen}
                                      className="flex items-center gap-1 text-[11px] font-medium text-navy hover:text-medteal"
                                    >
                                      {issueOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                                      问题详情（六要素）
                                    </button>
                                    {issueOpen && (
                                      <dl className="mt-2 space-y-1.5 rounded-lg border border-slate-200 bg-clinical-bg/50 p-3 text-xs">
                                        <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">问题名称</dt><dd className="font-medium text-navy">{chk.issue.title}</dd></div>
                                        <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">所属模块</dt><dd>{chk.issue.categoryTitle}</dd></div>
                                        <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">严重等级</dt><dd className={chk.issue.level === "blocker" ? "font-medium text-danger-med" : "font-medium text-amber-med"}>{chk.issue.level === "blocker" ? "阻断错误（不得发布）" : "警告（确认后可发布）"}</dd></div>
                                        <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">具体原因</dt><dd className="leading-5">{chk.issue.reason}</dd></div>
                                        <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">定位入口</dt><dd className="font-mono text-[11px] leading-5 text-navy">{chk.issue.location}</dd></div>
                                        <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">建议处理</dt><dd className="leading-5">{chk.issue.suggestion}</dd></div>
                                      </dl>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>

          <p className="mt-3 text-right font-mono text-[11px] text-slate-400">
            预检时间 {new Date(report.generatedAt).toLocaleString("zh-CN", { hour12: false })}
            {report.targetVersionId ? ` · 目标版本 ${report.targetVersionId}` : " · 全病例口径"}
          </p>
        </div>
      )}
    </section>
  );
}

function EditCaseDialog({ caseData, onClose, onSaved }: { caseData: CaseTemplate; onClose: () => void; onSaved: (msg: string) => void }) {
  const [form, setForm] = useState({
    title: caseData.title,
    disease: caseData.disease,
    difficulty: String(caseData.difficulty),
    summary: caseData.summary,
    patientName: caseData.identity.name,
    patientSex: caseData.identity.sex as "男" | "女",
    patientAge: String(caseData.identity.age),
    occupation: caseData.identity.occupation,
    chiefComplaint: caseData.identity.chiefComplaint,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch<{ updated: boolean; changed?: string[]; message?: string }>(`/api/teacher/cases/${caseData.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: form.title, disease: form.disease, summary: form.summary,
          difficulty: Number(form.difficulty) || caseData.difficulty,
          identity: {
            name: form.patientName, sex: form.patientSex, age: Number(form.patientAge) || caseData.identity.age,
            occupation: form.occupation, chiefComplaint: form.chiefComplaint,
          },
        }),
      });
      onSaved(res.updated ? `病例资料已更新（${(res.changed ?? []).join("、")}），留痕到最新可编辑版本。` : (res.message ?? "无变更"));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存失败");
      setBusy(false);
    }
  }

  const valid = form.title.trim() && form.disease.trim() && form.patientName.trim();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-deep/50 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="编辑病例资料">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold text-navy">编辑病例资料</h3>
        <p className="mt-0.5 text-[11px] text-slate-400">修改留痕到最新可编辑版本；已发布内容需先复制新草稿再改。</p>
        <div className="mt-4 space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">病例名称 <span className="text-danger-med">*</span></span>
            <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">疾病类目 <span className="text-danger-med">*</span></span>
            <input value={form.disease} onChange={(e) => setForm((f) => ({ ...f, disease: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">患者姓名 <span className="text-danger-med">*</span></span>
              <input value={form.patientName} onChange={(e) => setForm((f) => ({ ...f, patientName: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-2 py-2 text-sm outline-none focus:border-medteal" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">性别</span>
              <select value={form.patientSex} onChange={(e) => setForm((f) => ({ ...f, patientSex: e.target.value as "男" | "女" }))}
                className="w-full rounded-lg border border-slate-200 px-2 py-2 text-sm outline-none focus:border-medteal">
                <option value="女">女</option><option value="男">男</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">年龄</span>
              <input value={form.patientAge} onChange={(e) => setForm((f) => ({ ...f, patientAge: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-2 py-2 text-sm outline-none focus:border-medteal" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">职业</span>
              <input value={form.occupation} onChange={(e) => setForm((f) => ({ ...f, occupation: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-2 py-2 text-sm outline-none focus:border-medteal" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">难度 1-5</span>
              <input value={form.difficulty} onChange={(e) => setForm((f) => ({ ...f, difficulty: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-2 py-2 text-sm outline-none focus:border-medteal" />
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">主诉</span>
            <input value={form.chiefComplaint} onChange={(e) => setForm((f) => ({ ...f, chiefComplaint: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">病例摘要</span>
            <textarea value={form.summary} onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))} rows={3}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
          </label>
        </div>
        {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger-med" role="alert">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={onClose} disabled={busy}>取消</Button>
          <Button size="sm" onClick={() => void submit()} disabled={busy || !valid} className="bg-navy text-white hover:bg-navy/90">
            {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
            保存修改
          </Button>
        </div>
      </div>
    </div>
  );
}
