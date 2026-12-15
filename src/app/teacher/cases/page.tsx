"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive, Copy, FolderKanban, Loader2, Play, Plus, RotateCcw, Search, ShieldAlert, ShieldCheck, Undo2,
} from "lucide-react";
import { TeacherShell } from "@/components/teacher-nav";
import { PageError } from "@/components/page-error";
import { apiFetch } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import { caseVersionStatusOf, VERSION_STATUS_META, type CaseVersionStatus } from "@/lib/client/status-model";
import { cn } from "@/lib/utils";

type RawStatus = "draft" | "blocked" | "validated" | "published" | "archived";

interface VersionDto {
  id: string; version: string; status: RawStatus; conflictCount: number;
  createdAt: string; publishedAt?: string;
}
interface CaseRow {
  id: string; disease: string; title: string; difficulty: 1 | 2 | 3 | 4 | 5;
  playable: boolean; summary: string;
  identity: { name: string; sex: string; age: number };
  publishedVersion: { id: string; version: string } | null;
  latestDraftVersion: { id: string; version: string; status: RawStatus } | null;
  latestArchivedVersion: { id: string; version: string } | null;
  latestStatus: RawStatus | null;
  unresolvedConflicts: number;
  updatedAt: string | null;
  versions: VersionDto[];
}

const DIFFICULTY_LABEL: Record<number, { label: string; cls: string }> = {
  1: { label: "基础", cls: "bg-bg-page text-text-secondary" },
  2: { label: "基础", cls: "bg-bg-page text-text-secondary" },
  3: { label: "进阶", cls: "bg-navy-900/5 text-navy-700" },
  4: { label: "危重", cls: "bg-warning/10 text-warning" },
  5: { label: "危重", cls: "bg-warning/10 text-warning" },
};

/** 病例列表六态：草稿 / 待校验 / 存在冲突 / 可发布 / 已发布 / 已停用 */
type CaseListState = "DRAFT" | "CHECK_FAILED" | "CONFLICT" | "READY_TO_PUBLISH" | "PUBLISHED" | "ARCHIVED";

const LIST_STATE_META: Record<CaseListState, { label: string; cls: string; icon: typeof ShieldAlert }> = {
  DRAFT: { label: "草稿", cls: "bg-bg-page text-text-secondary", icon: Copy },
  CHECK_FAILED: { label: "待校验", cls: "bg-danger/10 text-danger", icon: ShieldAlert },
  CONFLICT: { label: "存在冲突", cls: "bg-warning/10 text-warning", icon: ShieldAlert },
  READY_TO_PUBLISH: { label: "可发布", cls: "bg-teal-050 text-teal-600", icon: ShieldCheck },
  PUBLISHED: { label: "已发布", cls: "bg-success/10 text-success", icon: Play },
  ARCHIVED: { label: "已停用", cls: "bg-bg-page text-text-secondary", icon: Archive },
};

function caseListState(c: CaseRow): CaseListState {
  if (c.unresolvedConflicts > 0) return "CONFLICT";
  const st = c.latestStatus ? caseVersionStatusOf(c.latestStatus) : null;
  return st ?? "DRAFT";
}

type StatusFilter = "all" | CaseVersionStatus;

export default function TeacherCasesPage() {
  const router = useRouter();
  const { me, authError } = useRequireRole("teacher");
  const [cases, setCases] = useState<CaseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [diseaseFilter, setDiseaseFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [conflictFilter, setConflictFilter] = useState<"all" | "conflict" | "clean">("all");
  const [acting, setActing] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const d = await apiFetch<{ cases: CaseRow[] }>("/api/teacher/cases");
      setCases(d.cases);
    } catch (e) {
      setError(e instanceof Error ? e.message : "病例库加载失败");
    }
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  const diseases = useMemo(() => Array.from(new Set((cases ?? []).map((c) => c.disease))), [cases]);

  const filtered = useMemo(() => {
    if (!cases) return [];
    const q = query.trim().toLowerCase();
    return cases.filter((c) => {
      if (q && !(`${c.title}${c.disease}${c.identity.name}`.toLowerCase().includes(q))) return false;
      if (diseaseFilter !== "all" && c.disease !== diseaseFilter) return false;
      if (statusFilter !== "all") {
        const st = c.latestStatus ? caseVersionStatusOf(c.latestStatus) : null;
        if (st !== statusFilter) return false;
      }
      if (conflictFilter === "conflict" && c.unresolvedConflicts === 0) return false;
      if (conflictFilter === "clean" && c.unresolvedConflicts > 0) return false;
      return true;
    });
  }, [cases, query, diseaseFilter, statusFilter, conflictFilter]);

  async function doAction(key: string, fn: () => Promise<unknown>, okMsg: string) {
    if (acting) return;
    setActing(key);
    setActionMsg(null);
    try {
      await fn();
      setActionMsg(okMsg);
      await load();
    } catch (e) {
      setActionMsg(e instanceof Error ? e.message : "操作失败");
    } finally {
      setActing(null);
    }
  }

  if (authError) return <PageError message={authError} onRetry={() => window.location.reload()} />;
  if (error) return <PageError message={error} onRetry={() => void load()} />;
  if (!me || !cases) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-clinical-bg">
        <Loader2 className="h-6 w-6 animate-spin text-navy/50" />
      </div>
    );
  }

  return (
    <TeacherShell userName={me.name}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-text-primary">病例管理</h1>
          <p className="mt-1 text-sm text-text-secondary">
            胆道感染病例家族 · {cases.length} 个病例 · 版本与发布管理
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-text-secondary lg:block">发布前必须通过一致性 / 状态机 / 量表 / 泄题 / 红线五项检查</span>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="flex h-11 items-center gap-1.5 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-teal-500 active:translate-y-px"
          >
            <Plus className="h-4 w-4" /> 创建病例
          </button>
        </div>
      </div>

      {/* 筛选工具条 */}
      <div className="mt-5 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索病例名称 / 疾病 / 患者…"
            className="h-9 w-full rounded-md border border-border bg-surface py-2 pl-8 pr-3 text-sm text-text-primary outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/25"
          />
        </div>
        <select
          value={diseaseFilter}
          onChange={(e) => setDiseaseFilter(e.target.value)}
          className="h-9 rounded-md border border-border px-2.5 text-sm text-text-primary outline-none focus:border-teal-600"
          aria-label="病例类型筛选"
        >
          <option value="all">全部类型</option>
          {diseases.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          className="h-9 rounded-md border border-border px-2.5 text-sm text-text-primary outline-none focus:border-teal-600"
          aria-label="版本状态筛选"
        >
          <option value="all">全部状态</option>
          {(Object.keys(VERSION_STATUS_META) as CaseVersionStatus[]).map((s) => (
            <option key={s} value={s}>{VERSION_STATUS_META[s].label}</option>
          ))}
        </select>
        <select
          value={conflictFilter}
          onChange={(e) => setConflictFilter(e.target.value as "all" | "conflict" | "clean")}
          className="h-9 rounded-md border border-border px-2.5 text-sm text-text-primary outline-none focus:border-teal-600"
          aria-label="冲突状态筛选"
        >
          <option value="all">全部冲突状态</option>
          <option value="conflict">有未确认冲突</option>
          <option value="clean">无冲突</option>
        </select>
        <span className="ml-auto font-mono text-xs text-text-secondary">{filtered.length} / {cases.length} 个病例</span>
      </div>

      {actionMsg && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary" role="status">
          <ShieldCheck className="h-4 w-4 text-teal-600" />
          <span className="flex-1">{actionMsg}</span>
          <button onClick={() => setActionMsg(null)} className="text-text-secondary hover:text-text-primary">知道了</button>
        </div>
      )}

      {/* 紧凑病例列表 */}
      <div className="mt-4 overflow-hidden rounded-lg border border-border bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-bg-page text-[11px] uppercase tracking-wide text-text-secondary">
                <th className="px-4 py-3 font-semibold">病例名称</th>
                <th className="px-3 py-3 font-semibold">已发布版本</th>
                <th className="px-3 py-3 font-semibold">最新草稿</th>
                <th className="px-3 py-3 font-semibold">患者</th>
                <th className="px-3 py-3 font-semibold">难度</th>
                <th className="px-3 py-3 font-semibold">发布状态</th>
                <th className="px-3 py-3 font-semibold">冲突</th>
                <th className="px-3 py-3 font-semibold">最近更新</th>
                <th className="px-3 py-3 font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((c) => {
                const diff = DIFFICULTY_LABEL[c.difficulty];
                const listState = caseListState(c);
                const stMeta = LIST_STATE_META[listState];
                const StIcon = stMeta.icon;
                const pubV = c.publishedVersion;
                const arcV = c.latestArchivedVersion;
                return (
                  <tr key={c.id} className="transition-colors duration-150 hover:bg-bg-page">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => router.push(`/teacher/cases/${c.id}`)}
                        className="group flex items-center gap-2 text-left"
                      >
                        <FolderKanban className="h-4 w-4 shrink-0 text-text-secondary transition group-hover:text-teal-600" />
                        <span>
                          <span className="block font-semibold text-text-primary group-hover:underline">{c.title}</span>
                          <span className="block text-[11px] text-text-secondary">{c.disease}</span>
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      {c.publishedVersion ? (
                        <span className="inline-flex items-center gap-1 rounded bg-teal-050 px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-600">
                          <Play className="h-3 w-3" /> {c.publishedVersion.version}
                        </span>
                      ) : (
                        <span className="text-[11px] text-text-secondary">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-text-secondary">
                      {c.latestDraftVersion ? c.latestDraftVersion.version : "—"}
                    </td>
                    <td className="px-3 py-3 text-xs text-text-secondary">
                      {c.identity.name} · {c.identity.sex} · {c.identity.age} 岁
                    </td>
                    <td className="px-3 py-3">
                      <span className={cn("rounded px-2 py-0.5 text-[11px] font-medium", diff.cls)}>
                        {diff.label}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={cn("inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold", stMeta.cls)}>
                        <StIcon className="h-3 w-3" aria-hidden /> {stMeta.label}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {c.unresolvedConflicts > 0 ? (
                        <div className="flex flex-col items-start gap-1">
                          <span className="font-mono text-[11px] font-semibold text-warning">{c.unresolvedConflicts} 项待确认</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => router.push(`/teacher/cases/${c.id}`)}
                              className="rounded border border-border px-1.5 py-0.5 text-[10px] text-text-primary transition-colors duration-150 hover:bg-bg-page"
                            >
                              查看冲突
                            </button>
                            <button
                              type="button"
                              onClick={() => router.push(`/teacher/cases/${c.id}`)}
                              className="rounded border border-warning/40 px-1.5 py-0.5 text-[10px] text-warning transition-colors duration-150 hover:bg-warning/5"
                            >
                              修复数据
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className="font-mono text-[11px] text-text-secondary">0</span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-text-secondary">
                      {c.updatedAt ? c.updatedAt.slice(0, 10) : "—"}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={acting !== null}
                          onClick={() => void doAction(`pub-${c.id}`, async () => {
                            const target = c.latestDraftVersion;
                            if (!target) throw new Error("无草稿/待发布版本");
                            const res = await apiFetch<{ published: boolean }>(`/api/teacher/cases/${c.id}/publish`, {
                              method: "POST", body: JSON.stringify({ versionId: target.id }),
                            });
                            if (!res.published) throw new Error("发布未通过");
                          }, `${c.title} 发布检查执行完成`)}
                          title="执行发布检查并发布最新草稿"
                          className="rounded-md border border-border p-1.5 text-text-secondary transition-colors duration-150 hover:border-teal-600/40 hover:text-teal-600 disabled:opacity-40"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                        </button>
                        {pubV && (
                          <button
                            type="button"
                            disabled={acting !== null}
                            onClick={() => void doAction(`unpub-${c.id}`, async () => {
                              await apiFetch(`/api/teacher/cases/${c.id}/unpublish`, {
                                method: "POST", body: JSON.stringify({ versionId: pubV.id }),
                              });
                            }, `${c.title} ${pubV.version} 已撤回（学生端不再可见）`)}
                            title="撤回已发布版本（回到待发布，学生端不可见）"
                            className="rounded-md border border-border p-1.5 text-text-secondary transition-colors duration-150 hover:border-warning/40 hover:text-warning disabled:opacity-40"
                          >
                            <Undo2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={acting !== null}
                          onClick={() => void doAction(`dup-${c.id}`, async () => {
                            const src = c.publishedVersion ?? c.latestDraftVersion;
                            if (!src) throw new Error("无可复制的版本");
                            await apiFetch(`/api/teacher/cases/${c.id}/duplicate`, {
                              method: "POST", body: JSON.stringify({ sourceVersionId: src.id }),
                            });
                          }, `${c.title} 已复制新草稿版本`)}
                          title="复制版本为新草稿"
                          className="rounded-md border border-border p-1.5 text-text-secondary transition-colors duration-150 hover:border-navy-700/40 hover:text-navy-700 disabled:opacity-40"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={acting !== null}
                          onClick={() => void doAction(`arc-${c.id}`, async () => {
                            const target = c.latestDraftVersion;
                            if (!target) throw new Error("无可归档的草稿版本");
                            await apiFetch(`/api/teacher/cases/${c.id}/archive`, {
                              method: "POST", body: JSON.stringify({ versionId: target.id }),
                            });
                          }, `${c.title} 最新草稿已归档`)}
                          title="归档最新草稿版本"
                          className="rounded-md border border-border p-1.5 text-text-secondary transition-colors duration-150 hover:border-danger/40 hover:text-danger disabled:opacity-40"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                        {arcV && (
                          <button
                            type="button"
                            disabled={acting !== null}
                            onClick={() => void doAction(`rst-${c.id}`, async () => {
                              await apiFetch(`/api/teacher/cases/${c.id}/restore`, {
                                method: "POST", body: JSON.stringify({ versionId: arcV.id }),
                              });
                            }, `${c.title} ${arcV.version} 已恢复为草稿`)}
                            title="恢复最近归档版本为草稿"
                            className="rounded-md border border-border p-1.5 text-text-secondary transition-colors duration-150 hover:border-teal-600/40 hover:text-teal-600 disabled:opacity-40"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-sm text-text-secondary">
                    没有符合筛选条件的病例
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <CreateCaseDialog
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); void load(); }}
        />
      )}
    </TeacherShell>
  );
}

function CreateCaseDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ title: "", disease: "", patientName: "", patientSex: "女" as "男" | "女", patientAge: "60", difficulty: "3", summary: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      await apiFetch("/api/teacher/cases", {
        method: "POST",
        body: JSON.stringify({
          title: form.title.trim(), disease: form.disease.trim(), patientName: form.patientName.trim(),
          patientSex: form.patientSex, patientAge: Number(form.patientAge) || 60,
          difficulty: Number(form.difficulty) || 3, summary: form.summary.trim(),
        }),
      });
      onCreated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "创建失败");
      setBusy(false);
    }
  }

  const valid = form.title.trim() && form.disease.trim() && form.patientName.trim();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-deep/50 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="创建病例">
      <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold text-navy">创建病例</h3>
        <p className="mt-0.5 text-[11px] text-slate-400">新建病例从草稿版本起步，通过发布检查后才可用于教学。</p>
        <div className="mt-4 space-y-3">
          {([
            ["title", "病例名称", "如：急性胆管炎（轻症）"],
            ["disease", "疾病类目", "如：急性胆管炎"],
            ["patientName", "患者姓名", "如：王桂芳"],
          ] as const).map(([key, label, ph]) => (
            <label key={key} className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">{label} <span className="text-danger-med">*</span></span>
              <input
                value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                placeholder={ph}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20"
              />
            </label>
          ))}
          <div className="grid grid-cols-3 gap-2">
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
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">难度 1-5</span>
              <input value={form.difficulty} onChange={(e) => setForm((f) => ({ ...f, difficulty: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-2 py-2 text-sm outline-none focus:border-medteal" />
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">教学摘要</span>
            <textarea value={form.summary} onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))} rows={2}
              className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
          </label>
          {err && <p className="text-xs text-danger-med" role="alert">{err}</p>}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600 transition hover:bg-slate-50 disabled:opacity-50">
            取消
          </button>
          <button type="button" onClick={() => void submit()} disabled={!valid || busy}
            className="flex items-center gap-1.5 rounded-lg bg-navy px-3 py-2 text-sm font-medium text-white transition hover:bg-navy/90 disabled:opacity-50">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            创建草稿
          </button>
        </div>
      </div>
    </div>
  );
}
