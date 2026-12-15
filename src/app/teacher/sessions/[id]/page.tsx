"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft, BadgeCheck, BookOpenCheck, ChevronDown, ClipboardList, Loader2,
  OctagonX, ScrollText, ShieldAlert, Sparkles,
} from "lucide-react";
import { TeacherShell } from "@/components/teacher-nav";
import { PageError } from "@/components/page-error";
import { apiFetch, fmtSimTime } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import type { RubricItem, ScoreEvent, ScoreEventType, ScoreSummary } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

// ============================================================
// 教师评分详情（任务E）：五维得分 + 细目得分/扣分 + 原始操作 +
// 评分规则 + 触发证据 + 安全事件 + 提示使用，支持阶段/维度/类型筛选
// ============================================================
// 历史种子会话（演示数据）的简化评分：仅五维归一化分 + 总分 + 安全事件 + 导师介入
interface HistoryScore {
  finalScore: number; moduleScore: number; competencyScore: number;
  dimensions: { code: string; title: string; score: number }[];
  safetyEvents: string[]; tutorL: [number, number, number];
  simMinutes: number; realMinutes: number; completedAt: string;
}
interface TeacherScoreData {
  session: {
    id: string; studentId: string; studentName: string; caseId: string; caseTitle: string;
    caseVersionId: string; rubricVersionId: string; status: string; stage: string;
    simMinute: number; realMinutes: number | null; completedAt: string | null; finalScore: number | null;
    className?: string;
  };
  historical?: boolean;
  historyScore?: HistoryScore | null;
  score: ScoreSummary | null;
  rubric: { id: string; name: string; moduleItems: RubricItem[]; competencyItems: RubricItem[] };
  timeline: { seq: number; id: string; type: string; simMinute: number; label: string }[];
  hintUsage: {
    l1: number; l2: number; l3: number; total: number;
    details: {
      id: string; level: 1 | 2 | 3; stage: string | null; at: number; reasonCode: string;
      triggerType: string; source: "ai" | "template" | "teacher"; teacherName: string | null; message: string;
    }[];
  };
  evidenceIndex: Record<string, { label: string; simMinute: number }>;
}

const EVENT_TYPE_META: Record<ScoreEventType, { chip: string }> = {
  得分: { chip: "bg-teal-050 text-teal-600" },
  扣分: { chip: "bg-danger/10 text-danger" },
  安全封顶: { chip: "bg-danger/10 text-danger" },
  提示扣分: { chip: "bg-warning/10 text-warning" },
  未覆盖: { chip: "bg-bg-page text-text-secondary" },
  不适用: { chip: "bg-bg-page text-text-secondary/70" },
};

const STAGE_FILTERS = [
  { key: "all", label: "全部环节" },
  { key: "inquiry", label: "问诊" },
  { key: "exam", label: "查体" },
  { key: "workup", label: "辅助检查" },
  { key: "diagnosis", label: "诊断" },
  { key: "treatment", label: "治疗" },
  { key: "global", label: "全流程" },
  { key: "safety", label: "安全红线" },
] as const;

const TYPE_FILTERS: { key: "all" | ScoreEventType; label: string }[] = [
  { key: "all", label: "全部类型" },
  { key: "得分", label: "得分" },
  { key: "扣分", label: "扣分" },
  { key: "未覆盖", label: "未覆盖" },
  { key: "安全封顶", label: "安全封顶" },
  { key: "提示扣分", label: "提示扣分" },
  { key: "不适用", label: "不适用" },
];

const STAGE_LABEL: Record<string, string> = {
  inquiry: "问诊", exam: "查体", workup: "辅助检查", diagnosis: "诊断", treatment: "治疗", done: "复盘",
};

export default function TeacherSessionScorePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { me, authError } = useRequireRole("teacher");
  const [data, setData] = useState<TeacherScoreData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [dimFilter, setDimFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | ScoreEventType>("all");

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await apiFetch<TeacherScoreData>(`/api/teacher/sessions/${params.id}/score`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "评分详情加载失败");
    }
  }, [params.id]);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  const events = useMemo(() => {
    const list = data?.score?.events ?? [];
    return list.filter((e) =>
      (stageFilter === "all" || e.stageId === stageFilter) &&
      (dimFilter === "all" || e.abilityDimension === dimFilter) &&
      (typeFilter === "all" || e.eventType === typeFilter));
  }, [data, stageFilter, dimFilter, typeFilter]);

  if (authError) return <PageError message={authError} onRetry={() => window.location.reload()} />;
  if (error) return <PageError message={error} onRetry={() => void load()} />;
  if (!me || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-text-secondary" />
      </div>
    );
  }

  const { session: sess, score, rubric, hintUsage, historical, historyScore } = data;
  const allEvents = score?.events ?? [];
  const dimFilters = [
    { key: "all", label: "全部维度" },
    ...(score?.dimensions.map((d) => ({ key: d.code, label: d.title })) ?? []),
    { key: "SAFETY", label: "安全红线" },
    { key: "AUTONOMY", label: "诊疗自主度" },
  ];

  return (
    <TeacherShell userName={me.name}>
      {/* 页头 */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => router.push("/teacher")}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-text-secondary transition hover:bg-bg-page hover:text-text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> 返回驾驶舱
        </button>
        <h1 className="text-base font-semibold text-text-primary">评分详情 · {sess.studentName}</h1>
        {sess.className && (
          <span className="rounded bg-bg-page px-2 py-0.5 text-[11px] text-text-secondary">{sess.className}</span>
        )}
        <span className="text-xs text-text-secondary">{sess.caseTitle}</span>
        <div className="ml-auto flex items-center gap-3 font-mono text-xs text-text-secondary">
          <span>{sess.realMinutes !== null ? `真实用时 ${sess.realMinutes}′` : `进行中 ${fmtSimTime(sess.simMinute)}`}</span>
          {sess.finalScore !== null && (
            <span className={cn("text-base font-bold",
              sess.finalScore >= 85 ? "text-success" : sess.finalScore >= 60 ? "text-text-primary" : "text-danger")}>
              {sess.finalScore} 分
            </span>
          )}
          <span className={cn("rounded px-2 py-0.5 text-[10px] font-medium",
            sess.status === "completed" ? "bg-teal-050 text-teal-600" : "bg-warning/10 text-warning")}>
            {sess.status === "completed" ? "已完成" : "未完成评分"}
          </span>
        </div>
      </div>

      {!score ? (
        historical && historyScore ? (
          <HistoryScoreView hs={historyScore} />
        ) : (
        <div className="mt-5 rounded-lg border border-dashed border-border bg-surface px-6 py-12 text-center">
          <ClipboardList className="mx-auto h-8 w-8 text-text-secondary/50" />
          <p className="mt-3 text-sm text-text-secondary">该会话尚未完成评分，学生完成诊疗后此处展示完整评分事件。</p>
        </div>
        )
      ) : (
        <>
          {/* 五维得分总览（点击卡片=按维度筛选事件） */}
          <section className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
            {score.dimensions.map((d) => {
              const gain = d.items.filter((i) => i.maxPoints > 0 && i.finalScore > 0).length;
              const lost = d.items.filter((i) => i.finalScore < i.maxPoints).length;
              const active = dimFilter === d.code;
              return (
                <button
                  key={d.code}
                  onClick={() => setDimFilter(active ? "all" : d.code)}
                  className={cn(
                    "rounded-lg border bg-surface p-4 text-left transition-colors duration-150",
                    active ? "border-teal-600 ring-1 ring-teal-600" : "border-border hover:border-teal-600/40",
                  )}
                >
                  <p className="text-xs text-text-secondary">{d.title}</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold text-navy-900">
                    {d.score}<span className="text-xs font-normal text-text-secondary"> /100</span>
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-text-secondary">原始分 {d.raw}/{d.rawMax}</p>
                  <p className="mt-1.5 text-[11px] text-text-secondary">
                    <span className="text-teal-600">得分项 {gain}</span>
                    <span className="mx-1 text-border">|</span>
                    <span className={lost > 0 ? "text-warning" : ""}>未满项 {lost}</span>
                  </p>
                </button>
              );
            })}
          </section>

          <div className="mt-5 grid items-start gap-4 xl:grid-cols-[1fr_320px]">
            {/* 主栏：筛选器 + 评分事件列表 */}
            <div className="min-w-0">
              <div className="rounded-lg border border-border bg-surface p-4">
                <FilterRow label="维度" options={dimFilters} value={dimFilter} onChange={setDimFilter} />
                <FilterRow label="阶段" options={STAGE_FILTERS.map((s) => ({ key: s.key, label: s.label }))} value={stageFilter} onChange={setStageFilter} />
                <FilterRow label="类型" options={TYPE_FILTERS} value={typeFilter} onChange={(v) => setTypeFilter(v as "all" | ScoreEventType)} />
                <p className="mt-3 border-t border-border pt-3 text-[11px] text-text-secondary">
                  共 <span className="font-mono font-semibold text-text-primary">{events.length}</span> / {allEvents.length} 条评分事件
                  （细目事件分数变化之和 = 维度原始分；安全封顶/提示/未覆盖/不适用不改变分数）
                </p>
              </div>

              <ul className="mt-3 space-y-2.5">
                {events.map((ev) => (
                  <EventCard key={ev.scoreEventId} ev={ev} evidenceIndex={data.evidenceIndex} />
                ))}
                {events.length === 0 && (
                  <li className="rounded-lg border border-dashed border-border bg-surface px-6 py-10 text-center text-sm text-text-secondary">
                    当前筛选条件下无评分事件。
                  </li>
                )}
              </ul>
            </div>

            {/* 右栏：提示使用 / 安全事件 / 原始操作 / 评分规则 */}
            <aside className="space-y-4">
              {/* 提示使用（次数与级别） */}
              <section className="rounded-lg border border-border bg-surface">
                <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                  <Sparkles className="h-4 w-4 text-teal-600" aria-hidden />
                  <h2 className="text-sm font-semibold text-text-primary">提示使用</h2>
                  <span className="ml-auto font-mono text-xs text-text-secondary">
                    L1×{hintUsage.l1} L2×{hintUsage.l2} L3×{hintUsage.l3}
                  </span>
                </div>
                {hintUsage.details.length === 0 ? (
                  <p className="px-4 py-4 text-xs text-text-secondary">全程未使用提示，完全自主完成。</p>
                ) : (
                  <ul className="max-h-64 divide-y divide-border overflow-y-auto">
                    {hintUsage.details.map((h) => (
                      <li key={h.id} className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className={cn("rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                            h.level === 1 ? "bg-teal-050 text-teal-600" : h.level === 2 ? "bg-warning/10 text-warning" : "bg-danger/10 text-danger")}>
                            L{h.level}
                          </span>
                          <span className="text-[11px] text-text-secondary">
                            {STAGE_LABEL[h.stage ?? ""] ?? "全流程"} · T+{h.at}′ · {h.source === "teacher" ? `教师${h.teacherName ? `（${h.teacherName}）` : ""}` : "系统"}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-text-secondary">{h.message}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* 安全事件 */}
              <section className="rounded-lg border border-border bg-surface">
                <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                  <ShieldAlert className="h-4 w-4 text-danger" aria-hidden />
                  <h2 className="text-sm font-semibold text-text-primary">安全事件</h2>
                  <span className="ml-auto font-mono text-xs text-text-secondary">{score.safetyEvents.length} 项</span>
                </div>
                {score.safetyEvents.length === 0 ? (
                  <p className="flex items-center gap-2 px-4 py-4 text-xs text-text-secondary">
                    <BadgeCheck className="h-3.5 w-3.5 text-success" /> 未触及安全红线。
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {score.safetyEvents.map((se) => (
                      <li key={se.id} className="px-4 py-2.5">
                        <p className="flex items-center gap-2 text-xs font-medium text-danger">
                          <OctagonX className="h-3.5 w-3.5" /> {se.title}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-text-secondary">
                          T+{se.at}′{se.capScore !== undefined && ` · 综合分封顶 ${se.capScore}`}
                          {se.zeroItemCodes?.length ? ` · 清零 ${se.zeroItemCodes.length} 细目` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* 学生原始操作时间线 */}
              <section className="rounded-lg border border-border bg-surface">
                <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                  <ScrollText className="h-4 w-4 text-navy-700" aria-hidden />
                  <h2 className="text-sm font-semibold text-text-primary">学生原始操作</h2>
                  <span className="ml-auto font-mono text-xs text-text-secondary">{data.timeline.length} 条</span>
                </div>
                <ul className="max-h-96 divide-y divide-border overflow-y-auto">
                  {data.timeline.map((t) => (
                    <li key={t.id} className="flex items-baseline gap-2 px-4 py-2">
                      <span className="shrink-0 font-mono text-[10px] font-semibold text-teal-600">T+{t.simMinute}′</span>
                      <span className="min-w-0 text-xs leading-5 text-text-secondary">{t.label}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* 完整评分规则 */}
              <section className="rounded-lg border border-border bg-surface">
                <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                  <BookOpenCheck className="h-4 w-4 text-navy-700" aria-hidden />
                  <h2 className="text-sm font-semibold text-text-primary">评分规则</h2>
                </div>
                <div className="px-4 py-3">
                  <p className="text-[11px] leading-5 text-text-secondary">{rubric.name}</p>
                  <ul className="mt-2 space-y-1.5">
                    {rubric.competencyItems.map((c) => (
                      <li key={c.id} className="flex items-center justify-between text-xs">
                        <span className="text-text-primary">{c.title}</span>
                        <span className="font-mono text-text-secondary">归一化 {c.maxPoints}</span>
                      </li>
                    ))}
                  </ul>
                  <RubricRuleList items={rubric.moduleItems} />
                </div>
              </section>
            </aside>
          </div>
        </>
      )}
    </TeacherShell>
  );
}

/** 历史种子会话（演示数据）评分视图：五维能力 + 安全事件 + 导师介入 + 概览 */
function HistoryScoreView({ hs }: { hs: HistoryScore }) {
  return (
    <div className="mt-5 space-y-4">
      {/* 数据性质说明 */}
      <div className="flex items-start gap-2.5 rounded-lg border border-teal-600/30 bg-teal-050 px-4 py-3 text-xs leading-relaxed text-text-secondary">
        <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
        <p>
          该学生为<span className="font-medium text-text-primary">演示历史会话</span>，已完成诊疗并产出五维岗位胜任力评估。
          演示数据不含逐条评分事件与原始操作时间线；学生实时完成诊疗后，此处展示完整评分事件流与证据链。
        </p>
      </div>

      {/* 五维岗位胜任力 */}
      <section>
        <h2 className="mb-2.5 text-sm font-semibold text-text-primary">五维岗位胜任力</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {hs.dimensions.map((d) => (
            <div key={d.code} className="rounded-lg border border-border bg-surface p-4">
              <p className="text-xs text-text-secondary">{d.title}</p>
              <p className={cn("mt-1.5 font-mono text-2xl font-bold",
                d.score >= 85 ? "text-success" : d.score >= 60 ? "text-navy-900" : "text-danger")}>
                {d.score}<span className="text-xs font-normal text-text-secondary"> /100</span>
              </p>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-bg-page">
                <div
                  className={cn("h-full rounded-full",
                    d.score >= 85 ? "bg-success" : d.score >= 60 ? "bg-teal-500" : "bg-danger")}
                  style={{ width: `${Math.min(100, Math.max(0, d.score))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* 安全事件 */}
        <section className="rounded-lg border border-border bg-surface p-4">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
            <ShieldAlert className="h-4 w-4 text-danger" /> 安全事件
            <span className="ml-auto font-mono text-xs font-normal text-text-secondary">{hs.safetyEvents.length} 项</span>
          </h2>
          {hs.safetyEvents.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {hs.safetyEvents.map((t, i) => (
                <li key={i} className="flex items-center gap-2 rounded-md bg-danger/5 px-3 py-2 text-xs text-danger">
                  <OctagonX className="h-3.5 w-3.5 shrink-0" /> {t}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-md bg-teal-050 px-3 py-2.5 text-xs text-teal-600">本次诊疗未触发安全红线，操作安全。</p>
          )}
        </section>

        {/* 导师介入 */}
        <section className="rounded-lg border border-border bg-surface p-4">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
            <Sparkles className="h-4 w-4 text-teal-600" /> 导师介入
          </h2>
          <div className="mt-3 grid grid-cols-3 gap-2.5">
            {[
              { label: "L1 启发", val: hs.tutorL[0], cls: "text-teal-600" },
              { label: "L2 聚焦", val: hs.tutorL[1], cls: "text-warning" },
              { label: "L3 纠偏", val: hs.tutorL[2], cls: "text-danger" },
            ].map((x) => (
              <div key={x.label} className="rounded-md border border-border bg-bg-page px-3 py-2.5 text-center">
                <p className={cn("font-mono text-xl font-bold", x.cls)}>{x.val}</p>
                <p className="mt-0.5 text-[11px] text-text-secondary">{x.label}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-text-secondary">
            导师介入越少，诊疗自主度越高；L3 纠偏提示表明存在流程或安全类问题，需重点关注。
          </p>
        </section>
      </div>

      {/* 概览数据 */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat label="综合总分" value={`${hs.finalScore}`} />
        <MiniStat label="流程规范分" value={`${hs.moduleScore}`} />
        <MiniStat label="岗位胜任力分" value={`${hs.competencyScore}`} />
        <MiniStat label="真实用时" value={`${hs.realMinutes}′`} mono />
      </section>
    </div>
  );
}

function MiniStat({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3.5">
      <p className="text-[11px] text-text-secondary">{label}</p>
      <p className={cn("mt-1 text-lg font-bold text-navy-900", mono && "font-mono")}>{value}</p>
    </div>
  );
}

/** 筛选 chip 行 */
function FilterRow({ label, options, value, onChange }: {
  label: string;
  options: readonly { key: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 first:mt-0">
      <span className="w-8 shrink-0 text-[11px] font-medium text-text-secondary">{label}</span>
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            "h-7 rounded-full border px-2.5 text-xs transition-colors duration-150",
            value === o.key
              ? "border-navy-900 bg-navy-900 text-white"
              : "border-border bg-surface text-text-secondary hover:border-navy-700/40",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 单条评分事件卡（类型 + 规则 + 阶段/维度 + 分数变化 + 判定说明 + 触发证据 + 证据链 + 建议） */
function EventCard({ ev, evidenceIndex }: {
  ev: ScoreEvent;
  evidenceIndex: Record<string, { label: string; simMinute: number }>;
}) {
  const [open, setOpen] = useState(false);
  const meta = EVENT_TYPE_META[ev.eventType];
  const evidenceItems = ev.evidenceEventIds
    .map((id) => evidenceIndex[id])
    .filter((e): e is { label: string; simMinute: number } => !!e)
    .sort((a, b) => a.simMinute - b.simMinute)
    .filter((e, i, arr) => arr.findIndex((x) => x.label === e.label && x.simMinute === e.simMinute) === i);
  return (
    <li className="rounded-lg border border-border bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", meta.chip)}>{ev.eventType}</span>
        <p className="text-sm font-medium text-text-primary">{ev.ruleName}</p>
        <span className="rounded bg-bg-page px-1.5 py-0.5 text-[10px] text-text-secondary">{ev.stageLabel}</span>
        <span className="rounded bg-navy-900/5 px-1.5 py-0.5 text-[10px] text-navy-700">{ev.dimensionTitle}</span>
        <span className={cn("ml-auto font-mono text-sm font-bold",
          ev.scoreDelta > 0 ? "text-teal-600" : ev.scoreDelta < 0 ? "text-danger" : "text-text-secondary/60")}>
          {ev.scoreDelta > 0 ? `+${ev.scoreDelta}` : ev.scoreDelta}
        </span>
      </div>
      <p className="mt-1.5 text-xs leading-5 text-text-secondary">{ev.explanation}</p>
      <p className="mt-1 font-mono text-[11px] leading-5 text-text-secondary/80">
        触发证据：{ev.triggerEvidence}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-text-secondary/60">
        <span className="font-mono">规则 {ev.ruleId}</span>
        {ev.operationId && <span className="font-mono">操作 {ev.operationId.slice(0, 18)}…</span>}
      </div>
      {ev.advice && (
        <p className="mt-2 rounded-md border-l-[3px] border-teal-600 bg-teal-050/60 px-3 py-2 text-xs leading-5 text-text-secondary">
          <span className="font-semibold text-teal-600">改进建议：</span>{ev.advice}
        </p>
      )}
      {evidenceItems.length > 0 && (
        <div className="mt-2">
          <button
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex items-center gap-1 text-[11px] font-medium text-teal-600 hover:text-teal-500"
          >
            <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
            证据链 {evidenceItems.length} 条
          </button>
          {open && (
            <ul className="mt-1.5 space-y-1 rounded-md bg-bg-page px-3 py-2">
              {evidenceItems.slice(0, 10).map((e, i) => (
                <li key={i} className="flex items-baseline gap-2 text-xs">
                  <span className="shrink-0 font-mono text-[10px] font-semibold text-teal-600">T+{e.simMinute}′</span>
                  <span className="leading-5 text-text-secondary">{e.label}</span>
                </li>
              ))}
              {evidenceItems.length > 10 && (
                <li className="text-[11px] text-text-secondary/70">… 共 {evidenceItems.length} 条，其余从略</li>
              )}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

/** 完整评分规则清单（按量表顺序，折叠展示细目） */
function RubricRuleList({ items }: { items: RubricItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 border-t border-border pt-2.5">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-1 text-[11px] font-medium text-navy-700 hover:text-navy-900"
      >
        <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
        细目规则 {items.length} 条（含扣分项）
      </button>
      {open && (
        <ul className="mt-2 max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {items.map((m) => (
            <li key={m.id} className="text-[11px] leading-5">
              <span className="font-mono text-text-secondary/70">{m.id}</span>
              <span className="ml-1.5 text-text-primary">{m.title}</span>
              <span className="ml-1.5 font-mono text-text-secondary">
                {m.maxPoints > 0 ? `${m.maxPoints} 分` : "扣分项"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
