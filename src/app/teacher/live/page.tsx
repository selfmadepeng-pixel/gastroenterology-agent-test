"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, BellRing, Eye, Loader2, PauseCircle, PlayCircle,
  Radio, RefreshCcw, Siren, StopCircle, Users, Wifi, WifiOff,
} from "lucide-react";
import { TeacherShell } from "@/components/teacher-nav";
import { PageError } from "@/components/page-error";
import { Button } from "@/components/ui/button";
import { apiFetch, CONDITION_LABEL, fmtSimTime } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import { stageToModule, MODULE_META } from "@/lib/client/status-model";
import type { ConditionPhase, Vitals } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

interface Intervention { id: string; level: 1 | 2 | 3; reasonCode: string; teacherName: string; at: number }
interface LiveSession {
  id: string; studentName: string; caseVersionId: string; caseTitle: string;
  status: "active" | "paused" | "completed" | "aborted";
  stage: string; state: string; stateTitle?: string; simMinute: number;
  vitals: Vitals; prevVitals: Vitals | null; condition: ConditionPhase;
  tutorCount: number; maxTutorLevel: number; safetyCount: number;
  lastAction: { type: string; simMinute: number; serverAt: string } | null;
  finalScore: number | null; realMinutes: number | null; needsAttention: boolean; riskReason: string | null;
  interventions: Intervention[]; pausedBy: string | null; eventSeq: number;
}
interface Competency { flow: number; know: number; decide: number; think: number; comm: number }
interface LiveHistory {
  id: string; studentName: string; className: string; caseTitle: string; finalScore: number; simMinutes: number;
  /** 真实练习用时（分钟）：进入会话 → 提交治疗方案 */
  realMinutes: number;
  safetyEvents: string[]; competency: Competency; completedAt: string;
}
interface ClassStat {
  className: string; count: number; avgScore: number; maxScore: number; minScore: number;
  safetyCount: number; avgMinute: number; comp: Competency; students: LiveHistory[];
}
interface LiveStats {
  active: number; paused: number; attention: number; completedTotal: number;
  safetyTotal: number; avgScore: number | null; avgMinute: number | null;
}
type Conn = "LIVE" | "RECONNECTING" | "STALE";
type Tab = "attention" | "running" | "done" | "class";

const CONN_META: Record<Conn, { label: string; cls: string }> = {
  LIVE: { label: "LIVE", cls: "bg-teal-050 text-teal-600" },
  RECONNECTING: { label: "RECONNECTING", cls: "bg-warning/10 text-warning" },
  STALE: { label: "STALE", cls: "bg-bg-page text-text-secondary" },
};

const POLL_MS = 8000;
const STALE_MS = 25000;

// 五维岗位胜任力维度（班级学情均值展示）
const COMP_DIMS: { key: keyof Competency; label: string }[] = [
  { key: "flow", label: "诊疗流程规范" },
  { key: "know", label: "医学知识掌握" },
  { key: "decide", label: "临床决策能力" },
  { key: "think", label: "诊疗思维能力" },
  { key: "comm", label: "医患沟通与人文关怀" },
];

// 班级名简写："2023 级临床医学 5 班" → "5 班"
function shortClass(cls: string): string {
  return cls.replace(/2023\s*级临床医学\s*/, "");
}

export default function LivePage() {
  const { me, authError } = useRequireRole("teacher");
  const [live, setLive] = useState<LiveSession[]>([]);
  const [history, setHistory] = useState<LiveHistory[]>([]);
  const [stats, setStats] = useState<LiveStats | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [conn, setConn] = useState<Conn>("LIVE");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("attention");
  const [acting, setActing] = useState<string | null>(null);
  const [interveneFor, setInterveneFor] = useState<LiveSession | null>(null);
  const lastOkRef = useRef<number>(Date.now());

  const load = useCallback(async () => {
    try {
      const d = await apiFetch<{ live: LiveSession[]; history: LiveHistory[]; stats: LiveStats }>("/api/teacher/live");
      setLive(d.live);
      setHistory(d.history);
      setStats(d.stats);
      setUpdatedAt(new Date());
      lastOkRef.current = Date.now();
      setConn("LIVE");
      setError(null);
    } catch (e) {
      setConn("RECONNECTING");
      if (!updatedAt) setError(e instanceof Error ? e.message : "课堂监控数据加载失败");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  useEffect(() => {
    const t = setInterval(() => { void load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  // STALE 判定：超过 25s 无成功响应
  useEffect(() => {
    const t = setInterval(() => {
      if (Date.now() - lastOkRef.current > STALE_MS) setConn("STALE");
    }, 3000);
    return () => clearInterval(t);
  }, []);

  // 班级学情聚合：按班级分组历史会话，派生人数/均分/分数区间/安全事件/平均用时/五维均值
  const classStats = useMemo<ClassStat[]>(() => {
    const map = new Map<string, LiveHistory[]>();
    for (const h of history) {
      const arr = map.get(h.className) ?? [];
      arr.push(h);
      map.set(h.className, arr);
    }
    const avg = (arr: LiveHistory[], f: (h: LiveHistory) => number) =>
      arr.length === 0 ? 0 : Math.round((arr.reduce((s, h) => s + f(h), 0) / arr.length) * 10) / 10;
    return [...map.entries()].map(([className, students]) => ({
      className,
      count: students.length,
      avgScore: avg(students, (h) => h.finalScore),
      maxScore: Math.max(...students.map((h) => h.finalScore)),
      minScore: Math.min(...students.map((h) => h.finalScore)),
      safetyCount: students.reduce((s, h) => s + h.safetyEvents.length, 0),
      avgMinute: avg(students, (h) => h.realMinutes),
      comp: {
        flow: avg(students, (h) => h.competency.flow),
        know: avg(students, (h) => h.competency.know),
        decide: avg(students, (h) => h.competency.decide),
        think: avg(students, (h) => h.competency.think),
        comm: avg(students, (h) => h.competency.comm),
      },
      students: [...students].sort((a, b) => b.finalScore - a.finalScore),
    })).sort((a, b) => a.className.localeCompare(b.className, "zh-CN"));
  }, [history]);

  async function control(s: LiveSession, action: "pause" | "resume" | "end") {
    if (acting) return;
    if (action === "end" && !window.confirm(`确认结束 ${s.studentName} 的会话？将立即按当前进度评分。`)) return;
    setActing(s.id + action);
    try {
      await apiFetch(`/api/teacher/live/${s.id}/control`, { method: "POST", body: JSON.stringify({ action }) });
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : "操作失败");
    } finally {
      setActing(null);
    }
  }

  if (authError) return <PageError message={authError} onRetry={() => window.location.reload()} />;
  if (error && !updatedAt) return <PageError message={error} onRetry={() => { setLoading(true); void load(); }} />;
  if (!me || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-clinical-bg">
        <Loader2 className="h-6 w-6 animate-spin text-navy/50" />
      </div>
    );
  }

  const running = [...live.filter((s) => s.status === "active" || s.status === "paused")]
    .sort((a, b) => Number(b.needsAttention) - Number(a.needsAttention) || b.safetyCount - a.safetyCount || b.simMinute - a.simMinute);
  // 需要关注优先：安全事件多 → 导师介入等级高 → 模拟时长长
  const attention = running
    .filter((s) => s.needsAttention)
    .sort((a, b) => b.safetyCount - a.safetyCount || b.maxTutorLevel - a.maxTutorLevel || b.simMinute - a.simMinute);
  const doneLive = live.filter((s) => s.status === "completed");
  const connMeta = CONN_META[conn];

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "attention", label: "需要关注", count: attention.length },
    { key: "running", label: "进行中", count: running.length },
    { key: "done", label: "已完成", count: doneLive.length + history.length },
    { key: "class", label: "班级学情", count: classStats.length },
  ];

  return (
    <TeacherShell userName={me.name}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-semibold text-text-primary">
            课堂监控
            <span className={cn("flex items-center gap-1.5 rounded px-2.5 py-1 font-mono text-xs font-medium", connMeta.cls)} aria-live="polite">
              {conn === "LIVE" ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {connMeta.label}
            </span>
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {updatedAt ? `数据更新于 ${updatedAt.toLocaleTimeString("zh-CN", { hour12: false })}` : ""}
            {" · 每 8 秒轮询"}
            {conn !== "LIVE" && <span className="text-warning"> · 连接异常，显示最近一次成功数据</span>}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} className="border-border text-text-primary hover:bg-bg-page">
          <RefreshCcw className="mr-1.5 h-3.5 w-3.5" /> 立即刷新
        </Button>
      </div>

      {/* 课堂统计汇总 */}
      {stats && (
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-7" aria-label="课堂统计">
          <StatCell label="进行中" value={String(stats.active)} accent="teal" />
          <StatCell label="已暂停" value={String(stats.paused)} />
          <StatCell label="需要关注" value={String(stats.attention)} accent={stats.attention > 0 ? "danger" : undefined} />
          <StatCell label="已完成" value={String(stats.completedTotal)} />
          <StatCell label="安全事件" value={String(stats.safetyTotal)} accent={stats.safetyTotal > 0 ? "warning" : undefined} />
          <StatCell label="历史平均分" value={stats.avgScore !== null ? String(stats.avgScore) : "—"} />
          <StatCell label="平均进度" value={stats.avgMinute !== null ? fmtSimTime(stats.avgMinute) : "—"} mono />
        </div>
      )}

      {/* 标签页（需要关注优先，历史记录降为次级） */}
      <div className="mt-5 flex gap-1 rounded-lg border border-border bg-surface p-1" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors duration-150",
              tab === t.key ? "bg-navy-900 text-white" : "text-text-secondary hover:bg-bg-page",
            )}
          >
            {t.key === "attention" && <Siren className="h-3.5 w-3.5" />}
            {t.key === "running" && <Radio className="h-3.5 w-3.5" />}
            {t.key === "class" && <Users className="h-3.5 w-3.5" />}
            {t.label}
            <span className={cn("rounded px-1.5 font-mono text-[10px]", tab === t.key ? "bg-white/20" : "bg-bg-page")}>
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {(tab === "attention" || tab === "running") && (
        <SessionCards
          sessions={tab === "attention" ? attention : running}
          emptyText={tab === "attention" ? "当前没有需要关注的会话。" : "当前没有进行中的模拟。学生开始诊疗后会实时出现在这里。"}
          acting={acting}
          onControl={control}
          onIntervene={(s) => setInterveneFor(s)}
        />
      )}

      {tab === "done" && (
        <div className="thin-scroll mt-4 overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-border bg-bg-page text-left text-xs text-text-secondary">
                <th className="px-5 py-2.5 font-medium">学生</th>
                <th className="px-5 py-2.5 font-medium">病例</th>
                <th className="px-5 py-2.5 font-medium">综合分</th>
                <th className="px-5 py-2.5 font-medium">真实用时</th>
                <th className="px-5 py-2.5 font-medium">安全事件</th>
                <th className="px-5 py-2.5 font-medium">完成时间</th>
                <th className="px-5 py-2.5 font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(() => {
                // 进行中接口的已完成会话与历史接口可能含同一 id，需去重，避免重复 key
                const merged = [...doneLive.map((s) => ({
                  id: s.id, studentName: s.studentName, caseTitle: s.caseTitle, finalScore: s.finalScore ?? 0,
                  realMinutes: s.realMinutes ?? 0, safetyEvents: s.safetyCount > 0 ? [`${s.safetyCount} 项`] : [],
                  completedAt: "",
                })), ...history];
                const seen = new Set<string>();
                const rows = merged.filter((h) => { if (seen.has(h.id)) return false; seen.add(h.id); return true; });
                return rows.map((h) => (
                <tr key={h.id}>
                  <td className="px-5 py-2.5 font-medium">{h.studentName}</td>
                  <td className="max-w-[180px] truncate px-5 py-2.5 text-xs text-text-secondary">{h.caseTitle || "—"}</td>
                  <td className={cn("px-5 py-2.5 font-mono font-bold",
                    h.finalScore >= 85 ? "text-success" : h.finalScore >= 60 ? "text-text-primary" : "text-danger")}>
                    {h.finalScore}
                  </td>
                  <td className="px-5 py-2.5 font-mono text-text-secondary">{h.realMinutes}′</td>
                  <td className="px-5 py-2.5">
                    {h.safetyEvents.length > 0
                      ? <span className="rounded bg-danger/10 px-2 py-0.5 text-xs text-danger">{h.safetyEvents.length} 项</span>
                      : <span className="text-xs text-text-secondary">—</span>}
                  </td>
                  <td className="px-5 py-2.5 text-xs text-text-secondary">
                    {h.completedAt ? new Date(h.completedAt).toLocaleString("zh-CN", { hour12: false }) : "本场次"}
                  </td>
                  <td className="px-5 py-2.5">
                    <Link href={`/teacher/sessions/${h.id}`}
                      className="rounded-md border border-border px-2.5 py-1 text-xs text-teal-600 transition-colors duration-150 hover:border-teal-600/40 hover:bg-teal-050">
                      评分详情
                    </Link>
                  </td>
                </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>
      )}

      {tab === "class" && <ClassAnalysis classes={classStats} students={history} />}

      {interveneFor && (
        <InterveneDialog
          session={interveneFor}
          onClose={() => setInterveneFor(null)}
          onSent={() => { setInterveneFor(null); void load(); }}
        />
      )}
    </TeacherShell>
  );
}

/** 班级学情分析：范围选择（全年级/各班）+ 五维能力均值 + 学生明细 */
function ClassAnalysis({ classes, students }: { classes: ClassStat[]; students: LiveHistory[] }) {
  const [sel, setSel] = useState<string>("all");

  const gradeAvg = students.length === 0 ? 0
    : Math.round((students.reduce((s, h) => s + h.finalScore, 0) / students.length) * 10) / 10;

  const scopeStudents = useMemo(() => {
    const arr = sel === "all" ? students : students.filter((s) => s.className === sel);
    return [...arr].sort((a, b) => b.finalScore - a.finalScore);
  }, [students, sel]);

  const scope = useMemo(() => {
    const n = scopeStudents.length;
    const avg = (f: (h: LiveHistory) => number) =>
      n === 0 ? 0 : Math.round((scopeStudents.reduce((s, h) => s + f(h), 0) / n) * 10) / 10;
    return {
      avg: avg((h) => h.finalScore),
      safety: scopeStudents.reduce((s, h) => s + h.safetyEvents.length, 0),
      minute: Math.round(avg((h) => h.realMinutes)),
      comp: {
        flow: avg((h) => h.competency.flow),
        know: avg((h) => h.competency.know),
        decide: avg((h) => h.competency.decide),
        think: avg((h) => h.competency.think),
        comm: avg((h) => h.competency.comm),
      },
    };
  }, [scopeStudents]);

  if (students.length === 0) {
    return (
      <div className="mt-4 rounded-lg border border-dashed border-border bg-surface px-6 py-12 text-center text-sm text-text-secondary">
        暂无历史会话数据，无法生成班级学情分析。
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-4">
      {/* 范围选择卡：全年级 + 各班 */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" role="group" aria-label="学情范围">
        <ScopeCard active={sel === "all"} onClick={() => setSel("all")} name="全年级" avgScore={gradeAvg}
          meta={`${students.length} 人`} />
        {classes.map((c) => (
          <ScopeCard key={c.className} active={sel === c.className} onClick={() => setSel(c.className)}
            name={shortClass(c.className)} avgScore={c.avgScore}
            meta={`${c.count} 人 · 安全 ${c.safetyCount} · ${c.minScore}–${c.maxScore} 分`} />
        ))}
      </div>

      {/* 五维岗位胜任力均值 */}
      <section className="rounded-lg border border-border bg-surface p-5">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-text-primary">
            {sel === "all" ? "全年级" : shortClass(sel)} · 五维岗位胜任力
          </h3>
          <span className="text-xs text-text-secondary">{scopeStudents.length} 人均值</span>
        </div>
        <div className="mt-2 divide-y divide-border">
          {COMP_DIMS.map((d) => {
            const v = scope.comp[d.key];
            return (
              <div key={d.key} className="flex items-center gap-3 py-2.5">
                <span className="w-36 shrink-0 text-xs text-text-secondary sm:w-44">{d.label}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-bg-page">
                  <div className={cn("h-full rounded-full transition-all duration-300",
                    v >= 85 ? "bg-success" : v >= 60 ? "bg-teal-500" : "bg-danger")}
                    style={{ width: `${Math.min(100, Math.max(0, v))}%` }} />
                </div>
                <span className={cn("w-12 shrink-0 text-right font-mono text-sm font-bold",
                  v >= 85 ? "text-success" : v >= 60 ? "text-navy-900" : "text-danger")}>{v}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* 学生明细（按综合分排序） */}
      <section className="thin-scroll overflow-x-auto rounded-lg border border-border bg-surface">
        <div className="flex min-w-[720px] flex-wrap items-baseline justify-between gap-2 border-b border-border bg-bg-page px-5 py-2.5">
          <h3 className="text-xs font-medium text-text-secondary">
            {sel === "all" ? "全年级" : shortClass(sel)} · 学生明细（按综合分排序）
          </h3>
          <span className="font-mono text-[11px] text-text-secondary">
            {scopeStudents.length} 人 · 均分 {scope.avg} · 安全 {scope.safety} 项 · 平均用时 {scope.minute}′
          </span>
        </div>
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-text-secondary">
              <th className="px-5 py-2.5 font-medium">学生</th>
              <th className="px-5 py-2.5 font-medium">班级</th>
              <th className="px-5 py-2.5 font-medium">病例</th>
              <th className="px-5 py-2.5 font-medium">综合分</th>
              <th className="px-5 py-2.5 font-medium">真实用时</th>
              <th className="px-5 py-2.5 font-medium">安全事件</th>
              <th className="px-5 py-2.5 font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {scopeStudents.map((h) => (
              <tr key={h.id}>
                <td className="px-5 py-2.5 font-medium">{h.studentName}</td>
                <td className="px-5 py-2.5 text-xs text-text-secondary">{shortClass(h.className)}</td>
                <td className="max-w-[180px] truncate px-5 py-2.5 text-xs text-text-secondary">{h.caseTitle || "—"}</td>
                <td className={cn("px-5 py-2.5 font-mono font-bold",
                  h.finalScore >= 85 ? "text-success" : h.finalScore >= 60 ? "text-text-primary" : "text-danger")}>
                  {h.finalScore}
                </td>
                <td className="px-5 py-2.5 font-mono text-text-secondary">{h.realMinutes}′</td>
                <td className="px-5 py-2.5">
                  {h.safetyEvents.length > 0
                    ? <span className="rounded bg-danger/10 px-2 py-0.5 text-xs text-danger">{h.safetyEvents.length} 项</span>
                    : <span className="text-xs text-text-secondary">—</span>}
                </td>
                <td className="px-5 py-2.5">
                  <Link href={`/teacher/sessions/${h.id}`}
                    className="rounded-md border border-border px-2.5 py-1 text-xs text-teal-600 transition-colors duration-150 hover:border-teal-600/40 hover:bg-teal-050">
                    评分详情
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/** 学情范围选择卡（全年级/单个班级） */
function ScopeCard({ active, onClick, name, avgScore, meta }: {
  active: boolean; onClick: () => void; name: string; avgScore: number; meta: string;
}) {
  return (
    <button onClick={onClick} aria-pressed={active} className={cn(
      "rounded-lg border p-4 text-left transition-colors duration-150",
      active ? "border-teal-600 bg-teal-050 ring-1 ring-teal-600" : "border-border bg-surface hover:border-teal-600/40",
    )}>
      <p className="truncate text-xs text-text-secondary">{name}</p>
      <p className={cn("mt-1.5 font-mono text-2xl font-bold",
        avgScore >= 85 ? "text-success" : avgScore >= 60 ? "text-navy-900" : "text-danger")}>
        {avgScore}<span className="text-xs font-normal text-text-secondary"> 分</span>
      </p>
      <p className="mt-1 truncate text-[11px] text-text-secondary">{meta}</p>
    </button>
  );
}

function StatCell({ label, value, accent, mono = false }: {
  label: string; value: string; accent?: "teal" | "warning" | "danger"; mono?: boolean;
}) {
  return (
    <div className={cn(
      "rounded-lg border bg-surface px-3 py-2.5",
      accent === "danger" ? "border-danger/40" : accent === "warning" ? "border-warning/40" : "border-border",
    )}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">{label}</p>
      <p className={cn(
        "mt-0.5 text-xl font-semibold tabular-nums",
        accent === "danger" ? "text-danger" : accent === "warning" ? "text-warning" : accent === "teal" ? "text-teal-600" : "text-text-primary",
        mono && "font-mono",
      )}>
        {value}
      </p>
    </div>
  );
}

function SessionCards({
  sessions, emptyText, acting, onControl, onIntervene,
}: {
  sessions: LiveSession[]; emptyText: string; acting: string | null;
  onControl: (s: LiveSession, a: "pause" | "resume" | "end") => void;
  onIntervene: (s: LiveSession) => void;
}) {
  if (sessions.length === 0) {
    return (
      <div className="mt-4 rounded-lg border border-dashed border-border bg-surface px-6 py-10 text-center">
        <p className="text-sm text-text-secondary">{emptyText}</p>
      </div>
    );
  }
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      {sessions.map((s) => (
        <SessionCard key={s.id} s={s} acting={acting} onControl={onControl} onIntervene={onIntervene} />
      ))}
    </div>
  );
}

function SessionCard({
  s, acting, onControl, onIntervene,
}: {
  s: LiveSession; acting: string | null;
  onControl: (s: LiveSession, a: "pause" | "resume" | "end") => void;
  onIntervene: (s: LiveSession) => void;
}) {
  const cond = CONDITION_LABEL[s.condition];
  const mod = stageToModule(s.stage as Parameters<typeof stageToModule>[0]);
  const trend = (cur: number, prev: number | undefined, goodDown?: boolean): { arrow: string; arrowCls: string } => {
    if (prev === undefined || Math.abs(cur - prev) < 0.01) return { arrow: "→", arrowCls: "text-white/40" };
    const up = cur > prev;
    const good = goodDown ? !up : up;
    return { arrow: up ? "↑" : "↓", arrowCls: good ? "text-emerald-300" : "text-red-400" };
  };
  const vitalCells: { v: string; label: string; danger: boolean; arrow: string; arrowCls: string }[] = [
    { v: `${Math.round(s.vitals.sbp)}/${Math.round(s.vitals.dbp)}`, label: "BP", danger: s.vitals.sbp < 90, ...trend(s.vitals.sbp, s.prevVitals?.sbp) },
    { v: String(Math.round(s.vitals.hr)), label: "HR", danger: s.vitals.hr >= 120, ...trend(s.vitals.hr, s.prevVitals?.hr, true) },
    { v: String(Math.round(s.vitals.spo2)), label: "SpO₂", danger: s.vitals.spo2 < 93, ...trend(s.vitals.spo2, s.prevVitals?.spo2) },
    { v: String(Math.round(s.vitals.urineMlH)), label: "尿量", danger: s.vitals.urineMlH < 30, ...trend(s.vitals.urineMlH, s.prevVitals?.urineMlH) },
    { v: fmtSimTime(s.simMinute), label: "时钟", danger: false, arrow: "", arrowCls: "" },
  ];

  return (
    <div className={cn(
      "rounded-lg border bg-surface",
      s.needsAttention ? "border-l-2 border-l-danger border-border" : "border-border",
    )}>
      <div className="flex items-center gap-3 border-b border-border px-5 py-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-050 text-sm font-bold text-teal-600">
          {s.studentName.slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-text-primary">
            {s.studentName}
            <span className="rounded bg-navy-900/5 px-2 py-0.5 text-[10px] font-medium text-navy-700">
              {mod ? MODULE_META[mod].label : s.stage}
            </span>
            <span className="rounded bg-bg-page px-2 py-0.5 font-mono text-[10px] text-text-secondary">
              {s.state} {s.stateTitle}
            </span>
            {s.status === "paused" && (
              <span className="rounded bg-warning/10 px-2 py-0.5 text-[10px] text-warning">已暂停 · {s.pausedBy}</span>
            )}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-text-secondary">
            {s.riskReason ?? `导师介入 ${s.tutorCount} 次${s.maxTutorLevel > 0 ? `（最高 L${s.maxTutorLevel}）` : ""}`}
            {s.lastAction && ` · 最近动作 ${s.lastAction.type} @${fmtSimTime(s.lastAction.simMinute)}`}
          </p>
        </div>
        {s.needsAttention && (
          <span className="flex items-center gap-1 rounded bg-danger/10 px-2.5 py-1 text-[11px] font-semibold text-danger">
            <Siren className="h-3.5 w-3.5" /> 需关注
          </span>
        )}
        <span className={cn("rounded-full border px-2 py-0.5 text-[10px]", cond.cls)}>{cond.label}</span>
      </div>

      {/* 迷你监护带（含趋势） */}
      <div className="grid grid-cols-5 divide-x divide-white/5 bg-navy-deep text-center">
        {vitalCells.map((c) => (
          <div key={c.label} className="px-2 py-2.5">
            <p className={cn("font-mono text-sm font-semibold", c.danger ? "animate-pulse text-red-400" : "text-emerald-300")}>
              {c.v}
              {c.arrow && <span className={cn("ml-0.5 text-[10px]", c.arrowCls)}>{c.arrow}</span>}
            </p>
            <p className="mt-0.5 text-[9px] tracking-wider text-white/40">{c.label}</p>
          </div>
        ))}
      </div>

      {/* 教师介入记录 */}
      {s.interventions.length > 0 && (
        <div className="border-t border-border px-5 py-2">
          <p className="text-[10px] font-medium text-text-secondary">教师介入记录</p>
          <ul className="mt-1 space-y-0.5">
            {s.interventions.slice(-2).map((iv) => (
              <li key={iv.id} className="flex items-center gap-2 text-[11px] text-text-secondary">
                <span className={cn("rounded px-1 font-mono text-[9px] font-bold text-white",
                  iv.level === 3 ? "bg-danger" : iv.level === 2 ? "bg-warning" : "bg-teal-600")}>L{iv.level}</span>
                <span className="flex-1 truncate">{iv.teacherName} · {iv.reasonCode}</span>
                <span className="font-mono text-[10px] text-text-secondary">{fmtSimTime(iv.at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 操作 */}
      <div className="flex flex-wrap items-center gap-2 rounded-b-lg border-t border-border px-5 py-2.5">
        <button type="button" onClick={() => onIntervene(s)} disabled={s.status !== "active"}
          className="flex h-9 items-center gap-1 rounded-md border border-teal-600/40 px-2.5 text-xs text-teal-600 transition-colors duration-150 hover:bg-teal-050 disabled:opacity-40">
          <BellRing className="h-3.5 w-3.5" /> 介入
        </button>
        {s.status === "active" ? (
          <button type="button" onClick={() => onControl(s, "pause")} disabled={acting !== null}
            className="flex h-9 items-center gap-1 rounded-md border border-warning/40 px-2.5 text-xs text-warning transition-colors duration-150 hover:bg-warning/5 disabled:opacity-40">
            <PauseCircle className="h-3.5 w-3.5" /> 暂停
          </button>
        ) : (
          <button type="button" onClick={() => onControl(s, "resume")} disabled={acting !== null}
            className="flex h-9 items-center gap-1 rounded-md border border-teal-600/40 px-2.5 text-xs text-teal-600 transition-colors duration-150 hover:bg-teal-050 disabled:opacity-40">
            <PlayCircle className="h-3.5 w-3.5" /> 恢复
          </button>
        )}
        <button type="button" onClick={() => onControl(s, "end")} disabled={acting !== null}
          className="flex h-9 items-center gap-1 rounded-md border border-danger/40 px-2.5 text-xs text-danger transition-colors duration-150 hover:bg-danger/5 disabled:opacity-40">
          <StopCircle className="h-3.5 w-3.5" /> 结束
        </button>
        <Link href={`/teacher/live/${s.id}`}
          className="ml-auto flex items-center gap-1 text-xs text-text-secondary transition-colors duration-150 hover:text-text-primary">
          <Eye className="h-3.5 w-3.5" /> 旁观
        </Link>
        {acting?.startsWith(s.id) && <Loader2 className="h-3.5 w-3.5 animate-spin text-text-secondary" />}
      </div>
    </div>
  );
}

function InterveneDialog({ session, onClose, onSent }: { session: LiveSession; onClose: () => void; onSent: () => void }) {
  const [level, setLevel] = useState<1 | 2 | 3>(1);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/teacher/live/${session.id}/intervene`, {
        method: "POST",
        body: JSON.stringify({ level, reason: reason.trim() || undefined, message: message.trim() || undefined }),
      });
      onSent();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "发送失败");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="教师介入">
      <div className="w-full max-w-md rounded-lg bg-surface p-5 shadow-float" onClick={(e) => e.stopPropagation()}>
        <h3 className="flex items-center gap-2 text-base font-semibold text-text-primary">
          <AlertTriangle className="h-4 w-4 text-warning" /> 介入 {session.studentName} 的会话
        </h3>
        <p className="mt-0.5 text-[11px] text-text-secondary">介入将实时出现在学生端导师区，并写入事件流（含教师/等级/原因/时间/事件序号）。</p>
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-medium text-text-secondary">介入等级</p>
          <div className="grid grid-cols-3 gap-2">
            {([1, 2, 3] as const).map((l) => (
              <button key={l} type="button" onClick={() => setLevel(l)}
                className={cn("rounded-md border px-3 py-2 text-sm font-medium transition-colors duration-150",
                  level === l
                    ? l === 3 ? "border-danger bg-danger text-white" : l === 2 ? "border-warning bg-warning text-white" : "border-teal-600 bg-teal-600 text-white"
                    : "border-border text-text-secondary hover:bg-bg-page")}>
                L{l} {l === 1 ? "启发" : l === 2 ? "聚焦" : "纠偏"}
              </button>
            ))}
          </div>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-medium text-text-secondary">介入原因</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="如：休克未复苏 / 检查优先级不当"
            className="w-full rounded-md border border-border px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/25" />
        </label>
        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-medium text-text-secondary">提示内容（留空使用等级模板）</span>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3}
            className="w-full resize-none rounded-md border border-border px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/25" />
        </label>
        {err && <p className="mt-2 text-xs text-danger" role="alert">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="rounded-md border border-border px-3 py-2 text-sm text-text-secondary transition-colors duration-150 hover:bg-bg-page disabled:opacity-50">
            取消
          </button>
          <button type="button" onClick={() => void send()} disabled={busy}
            className={cn("flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-white transition-colors duration-150 disabled:opacity-50",
              level === 3 ? "bg-danger hover:bg-danger/90" : "bg-teal-600 hover:bg-teal-500")}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            发送介入
          </button>
        </div>
      </div>
    </div>
  );
}
