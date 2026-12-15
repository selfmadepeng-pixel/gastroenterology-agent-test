"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen, ChevronDown, ChevronRight, FolderTree, GitBranch, Loader2, MessageSquareText, Sparkles,
} from "lucide-react";
import { TeacherShell } from "@/components/teacher-nav";
import { PageError } from "@/components/page-error";
import { apiFetch } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import type { KnowledgeNode } from "@/lib/domain/types";
import { KnowledgeGraphView, kgFromDomain } from "@/components/knowledge/knowledge-graph-view";
import { KnowledgeAssistant, type AssistantTopic } from "@/components/knowledge/assistant-panel";
import { cn } from "@/lib/utils";

type ReleaseStatus = "DRAFT" | "QUALITY_CHECK" | "REVIEWED" | "PUBLISHED";
interface Release { id: string; status: ReleaseStatus; modifiedBy: string; updatedAt: string }
interface KnowledgeResp {
  nodes: KnowledgeNode[];
  report: {
    releaseId: string; sourceFile: string; sourceRows: number; parsedNodes: number;
    invalidRows: number; conflictNodes: number;
    topLevelTopics: number; totalNodes: number; categoryNodes: number; knowledgePoints: number;
    conceptCount: number; procedureCount: number; factCount: number;
    tagKey: number; tagExam: number; tagHard: number; tagIdeology: number;
    orphanNodes: number; duplicatePaths: number;
    importIssues: string[];
    recentImports: { batch: string; file: string; rows: number; status: string; at: string }[];
  };
  caseRoots: { caseId: string; title: string; root: string }[];
  release: Release;
  releaseHistory: Release[];
}

const RELEASE_FLOW: { key: ReleaseStatus; label: string }[] = [
  { key: "DRAFT", label: "草稿" },
  { key: "QUALITY_CHECK", label: "质量检查" },
  { key: "REVIEWED", label: "已评审" },
  { key: "PUBLISHED", label: "已发布" },
];

const TAG_TONE: Record<string, string> = {
  重点: "bg-navy-900/5 text-navy-700",
  考点: "bg-teal-050 text-teal-600",
  难点: "bg-warning/10 text-warning",
  课程思政: "bg-danger/10 text-danger",
};

export default function KnowledgePage() {
  const { me, authError } = useRequireRole("teacher");
  const [data, setData] = useState<KnowledgeResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [topic, setTopic] = useState<AssistantTopic | null>(null);
  const [rightTab, setRightTab] = useState<"detail" | "assistant">("detail");
  const [acting, setActing] = useState(false);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await apiFetch<KnowledgeResp>("/api/teacher/knowledge"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "知识库加载失败");
    }
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  const byCode = useMemo(() => new Map((data?.nodes ?? []).map((n) => [n.code, n])), [data]);
  const childrenOf = useMemo(() => {
    const m = new Map<string, KnowledgeNode[]>();
    for (const n of data?.nodes ?? []) {
      if (!n.parent) continue;
      const l = m.get(n.parent) ?? [];
      l.push(n);
      m.set(n.parent, l);
    }
    return m;
  }, [data]);
  const root = useMemo(() => (data?.nodes ?? []).find((n) => n.parent === null) ?? null, [data]);
  const topCategories = useMemo(() => (root ? childrenOf.get(root.code) ?? [] : []), [root, childrenOf]);

  /** 子树节点集合（中栏图谱按选中类目聚焦） */
  const subtreeNodes = useMemo(() => {
    if (!data) return [];
    if (!selectedCode) return data.nodes;
    const out: KnowledgeNode[] = [];
    const walk = (code: string) => {
      const n = byCode.get(code);
      if (!n) return;
      out.push(n);
      for (const c of childrenOf.get(code) ?? []) walk(c.code);
    };
    walk(selectedCode);
    return out;
  }, [data, selectedCode, byCode, childrenOf]);

  const kgNodes = useMemo(() => kgFromDomain(subtreeNodes), [subtreeNodes]);

  const selected = selectedCode ? byCode.get(selectedCode) ?? null : null;
  const selectedStats = useMemo(() => {
    if (!selected) return null;
    let cats = 0;
    let points = 0;
    for (const n of subtreeNodes) {
      if (n.code === selected.code) continue;
      if (n.kind === "point") points += 1;
      else cats += 1;
    }
    return { cats, points, direct: childrenOf.get(selected.code)?.length ?? 0 };
  }, [selected, subtreeNodes, childrenOf]);

  async function releaseAction(action: "start_draft" | "advance") {
    if (acting) return;
    setActing(true);
    try {
      await apiFetch("/api/teacher/knowledge/release", { method: "POST", body: JSON.stringify({ action }) });
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : "操作失败");
    } finally {
      setActing(false);
    }
  }

  if (authError) return <PageError message={authError} onRetry={() => window.location.reload()} />;
  if (error) return <PageError message={error} onRetry={() => void load()} />;
  if (!me || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
      </div>
    );
  }

  const r = data.report;
  const releaseIdx = RELEASE_FLOW.findIndex((f) => f.key === data.release.status);

  return (
    <TeacherShell userName={me.name}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-text-primary">知识库</h1>
          <p className="mt-1 text-sm text-text-secondary">
            《消化病学》课程知识图谱 · {r.topLevelTopics} 个疾病类目 · {r.knowledgePoints} 个知识点
          </p>
        </div>
        <span className="font-mono text-xs text-text-secondary">{r.sourceFile}</span>
      </div>

      {/* 发布流程条 */}
      <section className="mt-4 rounded-lg border border-border bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <GitBranch className="h-4 w-4 text-teal-600" aria-hidden />
          <p className="text-sm font-semibold text-text-primary">知识包发布流程</p>
          <span className="font-mono text-xs text-text-secondary">{data.release.id}</span>
          <div className="flex flex-1 items-center gap-1.5" role="list" aria-label="发布流程阶段">
            {RELEASE_FLOW.map((f, i) => (
              <div key={f.key} className="flex items-center gap-1.5" role="listitem">
                <span className={cn(
                  "rounded px-2.5 py-1 text-[11px] font-medium",
                  i < releaseIdx ? "bg-teal-050 text-teal-600"
                    : i === releaseIdx ? "bg-teal-600 text-white"
                      : "bg-bg-page text-text-secondary",
                )}>
                  {f.label}
                </span>
                {i < RELEASE_FLOW.length - 1 && <ChevronRight className="h-3 w-3 text-border" aria-hidden />}
              </div>
            ))}
          </div>
          <span className="text-[11px] text-text-secondary">
            最近修改 {data.release.modifiedBy} · {new Date(data.release.updatedAt).toLocaleString("zh-CN", { hour12: false })}
          </span>
          {data.release.status === "PUBLISHED" ? (
            <button type="button" disabled={acting} onClick={() => void releaseAction("start_draft")}
              className="h-9 rounded-md border border-border px-3 text-xs text-text-primary transition-colors duration-150 hover:bg-bg-page disabled:opacity-50">
              开启新一轮修订
            </button>
          ) : (
            <button type="button" disabled={acting} onClick={() => void releaseAction("advance")}
              className="h-9 rounded-md bg-teal-600 px-3 text-xs font-medium text-white transition-colors duration-150 hover:bg-teal-500 active:translate-y-px disabled:opacity-50">
              {acting ? "处理中…" : `推进到${RELEASE_FLOW[releaseIdx + 1]?.label ?? ""}`}
            </button>
          )}
        </div>
      </section>

      {/* 三栏：疾病分类树 / 知识图谱 / 右栏（节点详情 · AI 助教 Tab） */}
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[240px_minmax(0,1fr)_340px]">
        {/* 左：疾病分类树 */}
        <aside className="rounded-lg border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <FolderTree className="h-4 w-4 text-teal-600" aria-hidden />
            <h2 className="text-sm font-semibold text-text-primary">疾病分类树</h2>
          </div>
          <div className="max-h-[640px] overflow-y-auto p-2">
            <button
              type="button"
              onClick={() => setSelectedCode(null)}
              className={cn(
                "flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150",
                selectedCode === null ? "bg-teal-050 font-medium text-teal-600" : "text-text-primary hover:bg-bg-page",
              )}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden />
              全部课程
            </button>
            <ul className="mt-1 space-y-0.5">
              {topCategories.map((cat) => {
                const subs = childrenOf.get(cat.code) ?? [];
                const open = openMap[cat.code] ?? false;
                const active = selectedCode === cat.code;
                return (
                  <li key={cat.code}>
                    <div className={cn(
                      "flex items-center gap-1 rounded-md pr-2 transition-colors duration-150",
                      active ? "bg-teal-050" : "hover:bg-bg-page",
                    )}>
                      <button
                        type="button"
                        aria-label={open ? `收起 ${cat.title}` : `展开 ${cat.title}`}
                        aria-expanded={open}
                        onClick={() => setOpenMap((m) => ({ ...m, [cat.code]: !open }))}
                        className="flex h-7 w-6 shrink-0 items-center justify-center text-text-secondary"
                      >
                        {subs.length > 0
                          ? (open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />)
                          : <span className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedCode(cat.code)}
                        className={cn(
                          "min-w-0 flex-1 truncate py-1.5 text-left text-[13px]",
                          active ? "font-medium text-teal-600" : "text-text-primary",
                        )}
                        title={cat.title}
                      >
                        {cat.title}
                      </button>
                      <span className="shrink-0 font-mono text-[10px] text-text-secondary">{subs.length}</span>
                    </div>
                    {open && subs.length > 0 && (
                      <ul className="ml-6 space-y-0.5 border-l border-border pl-2">
                        {subs.map((sub) => (
                          <li key={sub.code}>
                            <button
                              type="button"
                              onClick={() => setSelectedCode(sub.code)}
                              className={cn(
                                "w-full truncate rounded px-2 py-1 text-left text-xs transition-colors duration-150",
                                selectedCode === sub.code ? "bg-teal-050 font-medium text-teal-600" : "text-text-secondary hover:bg-bg-page",
                              )}
                              title={sub.title}
                            >
                              {sub.title}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>

        {/* 中：知识图谱 */}
        <div className="min-w-0">
          <KnowledgeGraphView
            key={selectedCode ?? "all"}
            nodes={kgNodes}
            courseName={selected ? selected.title : "消化病学"}
            onAsk={(question, node) => {
              setTopic({ question, title: node.path, nodeCode: node.id });
              setRightTab("assistant");
            }}
          />
        </div>

        {/* 右：节点详情 / AI 助教（Tab 切换，嵌入非弹窗） */}
        <aside className="overflow-hidden rounded-lg border border-border bg-surface">
          <div className="flex items-center gap-0.5 border-b border-border p-1" role="tablist" aria-label="右侧面板">
            {([["detail", "节点详情", Sparkles], ["assistant", "AI 助教", MessageSquareText]] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={rightTab === key}
                onClick={() => setRightTab(key)}
                className={cn(
                  "flex h-8 flex-1 items-center justify-center gap-1 rounded-md text-[11px] font-medium transition-colors duration-150",
                  rightTab === key ? "bg-navy-900/[0.06] text-navy-900" : "text-text-secondary hover:text-text-primary",
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
              </button>
            ))}
          </div>

          {rightTab === "assistant" ? (
            <KnowledgeAssistant topic={topic} className="h-[560px] rounded-none border-0" />
          ) : !selected ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-text-secondary">在左侧分类树选择疾病类目或知识点，</p>
              <p className="mt-1 text-sm text-text-secondary">此处显示其详情与统计。</p>
              <p className="mt-4 font-mono text-xs text-text-secondary">
                全课程 {r.totalNodes} 节点 · {r.knowledgePoints} 知识点
              </p>
            </div>
          ) : (
            <div className="max-h-[560px] space-y-4 overflow-y-auto p-4">
              <div>
                <p className="font-mono text-[11px] text-text-secondary">{selected.code}</p>
                <h3 className="mt-1 text-base font-semibold leading-6 text-text-primary">{selected.title}</h3>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-bg-page px-2 py-0.5 text-[11px] text-text-secondary">
                    {selected.kind === "point" ? "知识点" : "类目"}
                  </span>
                  {selected.type && (
                    <span className="rounded bg-bg-page px-2 py-0.5 text-[11px] text-text-secondary">{selected.type}</span>
                  )}
                  {selected.tags.map((t) => (
                    <span key={t} className={cn("rounded px-2 py-0.5 text-[11px] font-medium", TAG_TONE[t] ?? "bg-bg-page text-text-secondary")}>
                      {t}
                    </span>
                  ))}
                </div>
              </div>

              {selectedStats && (
                <dl className="grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
                  <div>
                    <dt className="text-[11px] text-text-secondary">直接子项</dt>
                    <dd className="mt-0.5 font-mono text-lg font-bold text-text-primary">{selectedStats.direct}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">子类目</dt>
                    <dd className="mt-0.5 font-mono text-lg font-bold text-text-primary">{selectedStats.cats}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">知识点</dt>
                    <dd className="mt-0.5 font-mono text-lg font-bold text-teal-600">{selectedStats.points}</dd>
                  </div>
                </dl>
              )}

              {selected.content && (
                <div className="border-t border-border pt-3">
                  <p className="text-[11px] font-medium text-text-secondary">内容摘要</p>
                  <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-text-primary">{selected.content}</p>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setTopic({
                    question: `请讲解「${selected.title}」这一${selected.kind === "point" ? "知识点" : "疾病类目"}的核心内容。`,
                    title: selected.title,
                    nodeCode: selected.code,
                  });
                  setRightTab("assistant");
                }}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-teal-600 text-sm font-medium text-white transition-colors duration-150 hover:bg-teal-500 active:translate-y-px"
              >
                <MessageSquareText className="h-4 w-4" aria-hidden /> AI 讲解此节点
              </button>
            </div>
          )}
        </aside>
      </div>
    </TeacherShell>
  );
}
