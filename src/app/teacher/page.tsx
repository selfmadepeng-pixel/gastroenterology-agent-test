"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, AlertOctagon, BellRing, Eye, HeartPulse, Loader2, Radio, ShieldAlert,
  UserRound, Users, WifiOff,
} from "lucide-react";
import { TeacherShell } from "@/components/teacher-nav";
import { PageError } from "@/components/page-error";
import { StudentAdmin } from "@/components/teacher/student-admin";
import { TeacherAdmin } from "@/components/teacher/teacher-admin";
import { apiFetch, fmtSimTime } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import { cn } from "@/lib/utils";

interface Dashboard {
  overview: {
    enrolled: number; completed: number; completionRate: number;
    avgScore: number; avgMinutes: number; activeNow: number;
    pretestPassed: number; pretestTotal: number;
  };
  risk: {
    criticalStudents: {
      sessionId: string; studentName: string; state: string; stateTitle: string;
      simMinute: number; paused: boolean; riskLevel: "critical" | "watch"; reason: string;
    }[];
    unresolvedSafety: {
      sessionId: string; studentName: string; title: string;
      severity: "warning" | "critical"; capScore: number | null; at: number;
    }[];
    interventionQueue: {
      sessionId: string; studentName: string; level: 1 | 2 | 3;
      source: "ai" | "template" | "teacher"; reasonCode: string; pendingCount: number; at: number;
    }[];
    connectionAnomalies: number;
  };
  safetyKpi: {
    severeCount: number; unresolvedCount: number; affectedStudents: number;
    topTypes: { title: string; count: number }[];
  };
  /** 能力维度均值（统一评分配置 rubric v2.0 驱动）；无评分数据时为 null（前端空态，不补维度） */
  competencyBars: { dim: string; code: string; avg: number; max: number }[] | null;
  recent: {
    id: string; studentName: string; finalScore: number; simMinutes: number; realMinutes: number;
    safetyEvents: string[]; completedAt: string;
  }[];
  scoreDistribution: { range: string; count: number }[];
}

export default function TeacherDashboard() {
  const router = useRouter();
  const { me, authError } = useRequireRole("teacher");
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await apiFetch<Dashboard>("/api/teacher/dashboard"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "驾驶舱数据加载失败");
    }
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  if (authError) return <PageError message={authError} onRetry={() => window.location.reload()} />;
  if (error) return <PageError message={error} onRetry={() => void load()} />;
  if (!me || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-text-secondary" />
      </div>
    );
  }

  const { overview, risk, safetyKpi } = data;
  const maxDist = Math.max(1, ...data.scoreDistribution.map((d) => d.count));
  const criticalCount = risk.criticalStudents.filter((s) => s.riskLevel === "critical").length;
  const safetyTotal = risk.unresolvedSafety.length + safetyKpi.severeCount;

  const kpis = [
    {
      label: "完成率", value: `${overview.completionRate}%`, sub: `${overview.completed}/${overview.enrolled} 人完成`,
      icon: Users, tone: "ok" as const,
    },
    {
      label: "平均成绩", value: String(overview.avgScore), sub: "五维综合分（含安全封顶）",
      icon: Activity, tone: "ok" as const,
    },
    {
      label: "平均用时", value: `${overview.avgMinutes}′`, sub: "真实用时 · 进入至提交方案",
      icon: UserRound, tone: "ok" as const,
    },
    {
      label: "安全事件", value: String(safetyTotal),
      sub: risk.unresolvedSafety.length > 0 ? `未处理 ${risk.unresolvedSafety.length} 起` : "进行中会话无未处理事件",
      icon: ShieldAlert, tone: safetyTotal > 0 ? ("danger" as const) : ("ok" as const),
    },
  ];

  return (
    <TeacherShell userName={me.name}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-text-primary">教学驾驶舱</h1>
          <p className="mt-1 text-sm text-text-secondary">谁在模拟 · 谁有安全风险 · 什么问题需要处理</p>
        </div>
        <button
          type="button"
          onClick={() => router.push("/teacher/live")}
          className="flex h-11 items-center gap-2 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-teal-500 active:translate-y-px"
        >
          <Radio className="h-4 w-4" /> 课堂监控 · {overview.activeNow} 人正在模拟
        </button>
      </div>

      {/* 四个核心指标 */}
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpis.map(({ icon: Icon, label, value, sub, tone }) => (
          <div key={label} className="rounded-lg border border-border bg-surface p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-text-secondary">{label}</p>
              <Icon
                className={cn("h-4 w-4", tone === "danger" ? "text-danger" : "text-teal-600")}
                strokeWidth={1.8}
                aria-hidden
              />
            </div>
            <p className={cn(
              "mt-2 font-mono text-[28px] font-bold leading-9",
              tone === "danger" ? "text-danger" : "text-text-primary",
            )}>
              {value}
            </p>
            <p className="mt-1 text-xs text-text-secondary">{sub}</p>
          </div>
        ))}
      </div>

      {/* 问题一：哪些学生正在模拟？ */}
      <section className="mt-6 rounded-lg border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-5 py-3.5">
          <Activity className="h-4 w-4 text-teal-600" aria-hidden />
          <h2 className="text-sm font-semibold text-text-primary">正在模拟的学生</h2>
          <span className="ml-1 font-mono text-xs text-text-secondary">{overview.activeNow} 人</span>
          <button
            type="button"
            onClick={() => router.push("/teacher/live")}
            className="ml-auto text-xs text-teal-600 transition-colors duration-150 hover:text-teal-500"
          >
            进入课堂监控 →
          </button>
        </div>
        {risk.interventionQueue.length === 0 && data.recent.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-text-secondary">暂无进行中会话，最近也没有完成记录。</p>
        ) : (
          <div className="grid lg:grid-cols-2">
            <div className="border-b border-border lg:border-b-0 lg:border-r">
              <p className="border-b border-border px-5 py-2 text-[11px] font-medium uppercase tracking-wide text-text-secondary">
                进行中 · 导师提示待响应
              </p>
              {risk.interventionQueue.length === 0 ? (
                <p className="px-5 py-6 text-sm text-text-secondary">暂无待响应的导师提示。</p>
              ) : (
                <ul className="divide-y divide-border">
                  {risk.interventionQueue.map((q) => (
                    <li key={q.sessionId} className="flex items-center gap-3 px-5 py-3">
                      <span className={cn(
                        "rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-white",
                        q.level === 3 ? "bg-danger" : q.level === 2 ? "bg-warning" : "bg-teal-600",
                      )}>
                        L{q.level}
                      </span>
                      <span className="text-sm font-medium text-text-primary">{q.studentName}</span>
                      <span className="min-w-0 flex-1 truncate text-xs text-text-secondary">
                        {q.pendingCount} 条提示待响应 · {q.reasonCode}
                      </span>
                      <span className="font-mono text-[10px] text-text-secondary">{fmtSimTime(q.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="border-b border-border px-5 py-2 text-[11px] font-medium uppercase tracking-wide text-text-secondary">
                最近完成
              </p>
              <ul className="divide-y divide-border">
                {data.recent.slice(0, 5).map((r) => (
                  <li key={r.id}
                    onClick={() => router.push(`/teacher/sessions/${r.id}`)}
                    className="flex cursor-pointer items-center gap-3 px-5 py-3 transition-colors duration-150 hover:bg-bg-page"
                    title="查看评分详情">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-050 text-xs font-bold text-teal-600">
                      {r.studentName.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-text-primary">{r.studentName}</p>
                      <p className="font-mono text-[11px] text-text-secondary">用时 {r.realMinutes}′</p>
                    </div>
                    {r.safetyEvents.length > 0 && (
                      <span className="rounded bg-danger/10 px-2 py-0.5 text-[10px] font-medium text-danger">
                        安全×{r.safetyEvents.length}
                      </span>
                    )}
                    <span className={cn(
                      "font-mono text-sm font-bold",
                      r.finalScore >= 85 ? "text-success" : r.finalScore >= 60 ? "text-text-primary" : "text-danger",
                    )}>
                      {r.finalScore}
                    </span>
                  </li>
                ))}
                {data.recent.length === 0 && (
                  <li className="px-5 py-6 text-sm text-text-secondary">尚无完成记录。</li>
                )}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* 问题二：哪些学生出现安全风险？ */}
      <section className="mt-5 grid gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface lg:col-span-2">
          <div className="flex items-center gap-2 border-b border-border px-5 py-3.5">
            <HeartPulse className="h-4 w-4 text-danger" aria-hidden />
            <h2 className="text-sm font-semibold text-text-primary">出现安全风险的学生</h2>
            <span className="ml-1 font-mono text-xs text-text-secondary">
              {risk.criticalStudents.length} 人{criticalCount > 0 && `（危急 ${criticalCount}）`}
            </span>
          </div>
          {risk.criticalStudents.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-text-secondary">当前无危急或需关注的学生。</p>
          ) : (
            <ul className="divide-y divide-border">
              {risk.criticalStudents.map((s) => (
                <li key={s.sessionId} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <span className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                    s.riskLevel === "critical" ? "bg-danger/10 text-danger" : "bg-warning/10 text-warning",
                  )}>
                    {s.studentName.slice(0, 1)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-text-primary">
                      {s.studentName}
                      <span className={cn(
                        "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white",
                        s.riskLevel === "critical" ? "bg-danger" : "bg-warning",
                      )}>
                        {s.state} · {s.stateTitle}
                      </span>
                      {s.paused && <span className="rounded bg-bg-page px-2 py-0.5 text-[10px] text-text-secondary">已暂停</span>}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-text-secondary">{s.reason} · 模拟 {fmtSimTime(s.simMinute)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => router.push("/teacher/live")}
                    className="flex h-9 items-center gap-1 rounded-md border border-border px-3 text-xs text-text-primary transition-colors duration-150 hover:bg-bg-page"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden /> 去介入
                  </button>
                </li>
              ))}
            </ul>
          )}
          {risk.unresolvedSafety.length > 0 && (
            <div className="border-t border-border">
              <p className="px-5 py-2 text-[11px] font-medium uppercase tracking-wide text-text-secondary">未处理安全事件</p>
              <ul className="divide-y divide-border border-t border-border">
                {risk.unresolvedSafety.map((e, i) => (
                  <li key={`${e.sessionId}-${i}`} className="flex items-center gap-2 px-5 py-2.5 text-xs">
                    <AlertOctagon className={cn("h-3.5 w-3.5 shrink-0", e.severity === "critical" ? "text-danger" : "text-warning")} aria-hidden />
                    <span className="font-medium text-text-primary">{e.studentName}</span>
                    <span className="min-w-0 flex-1 truncate text-text-secondary">{e.title}</span>
                    {e.capScore !== null && (
                      <span className="rounded bg-danger/10 px-1.5 py-0.5 font-mono text-[10px] text-danger">封顶 {e.capScore}</span>
                    )}
                    <span className="font-mono text-[10px] text-text-secondary">{fmtSimTime(e.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="rounded-lg border border-border bg-surface p-5">
          <h3 className="text-sm font-semibold text-text-primary">安全事件概览</h3>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {[
              { label: "严重事件", value: safetyKpi.severeCount, cls: "text-danger" },
              { label: "未处理", value: safetyKpi.unresolvedCount, cls: safetyKpi.unresolvedCount > 0 ? "text-warning" : "text-text-primary" },
              { label: "受影响学生", value: safetyKpi.affectedStudents, cls: "text-text-primary" },
            ].map((k) => (
              <div key={k.label} className="rounded-md bg-bg-page p-3 text-center">
                <p className={cn("font-mono text-xl font-bold", k.cls)}>{k.value}</p>
                <p className="mt-0.5 text-[11px] text-text-secondary">{k.label}</p>
              </div>
            ))}
          </div>
          <h4 className="mt-5 text-xs font-semibold text-text-secondary">主要事件类型</h4>
          {safetyKpi.topTypes.length === 0 ? (
            <p className="mt-3 text-xs text-text-secondary">暂无安全事件记录。</p>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {safetyKpi.topTypes.map((s) => (
                <li key={s.title} className="flex items-center gap-2 text-xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-text-secondary">{s.title}</span>
                  <span className="font-mono text-danger">×{s.count}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* 问题三：什么教学问题需要处理？ */}
      <section className="mt-5 rounded-lg border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-5 py-3.5">
          <BellRing className="h-4 w-4 text-warning" aria-hidden />
          <h2 className="text-sm font-semibold text-text-primary">需要处理的教学问题</h2>
        </div>
        <div className="grid lg:grid-cols-3">
          <button
            type="button"
            onClick={() => router.push("/teacher/live")}
            className="flex items-center gap-3 border-b border-border px-5 py-4 text-left transition-colors duration-150 hover:bg-bg-page lg:border-b-0 lg:border-r"
          >
            <BellRing className="h-4 w-4 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-text-primary">等待介入响应</p>
              <p className="text-xs text-text-secondary">导师提示学生未响应</p>
            </div>
            <span className={cn("font-mono text-xl font-bold", risk.interventionQueue.length > 0 ? "text-warning" : "text-text-primary")}>
              {risk.interventionQueue.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/teacher/live")}
            className="flex items-center gap-3 border-b border-border px-5 py-4 text-left transition-colors duration-150 hover:bg-bg-page lg:border-b-0 lg:border-r"
          >
            <WifiOff className="h-4 w-4 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-text-primary">连接 / 进度异常</p>
              <p className="text-xs text-text-secondary">暂停会话待跟进</p>
            </div>
            <span className={cn("font-mono text-xl font-bold", risk.connectionAnomalies > 0 ? "text-warning" : "text-text-primary")}>
              {risk.connectionAnomalies}
            </span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/teacher/cases")}
            className="flex items-center gap-3 px-5 py-4 text-left transition-colors duration-150 hover:bg-bg-page"
          >
            <ShieldAlert className={cn("h-4 w-4 shrink-0", risk.unresolvedSafety.length > 0 ? "text-danger" : "text-text-secondary")} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-text-primary">病例与内容维护</p>
              <p className="text-xs text-text-secondary">冲突确认 / 发布检查</p>
            </div>
            <span className="text-xs text-teal-600">前往 →</span>
          </button>
        </div>
      </section>

      {/* 教学质量概览（次级信息） */}
      <section className="mt-5 grid gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold text-text-primary">班级评分视图</h2>
          <p className="mt-0.5 text-xs text-text-secondary">五维岗位胜任力 · 维度取自统一评分配置（rubric v2.0）· 各维归一化 0-100 不相加 · 虚线为课程目标线 80%</p>
          {data.competencyBars && data.competencyBars.length > 0 ? (
            <div className="mt-4 grid gap-6 md:grid-cols-2">
              <CompetencyRadar bars={data.competencyBars} />
              <BarChart
                title="五维能力分"
                bars={data.competencyBars.map((b) => ({ label: b.dim, value: b.avg, max: b.max }))}
              />
            </div>
          ) : (
            <div className="mt-4 rounded-md border border-dashed border-border p-4">
              <p className="text-xs font-semibold text-text-primary">五维能力分</p>
              <p className="mt-2 text-xs leading-5 text-text-secondary">
                暂无评分数据。学生完成模拟评分后，此处自动呈现班级五维均值（雷达与条形图同源）。
              </p>
            </div>
          )}
        </div>
        <div className="rounded-lg border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-text-primary">综合分分布</h2>
          <div className="mt-4 space-y-3">
            {data.scoreDistribution.map((d) => (
              <div key={d.range} className="flex items-center gap-3">
                <span className="w-12 font-mono text-xs text-text-secondary">{d.range}</span>
                <div className="h-6 flex-1 overflow-hidden rounded bg-bg-page">
                  <div
                    className={cn(
                      "flex h-full items-center justify-end rounded px-2 font-mono text-[11px] text-white",
                      d.range === "<60" ? "bg-danger/80" : d.range === "60-70" ? "bg-warning/80" : "bg-teal-600",
                    )}
                    style={{ width: `${Math.max(6, (d.count / maxDist) * 100)}%` }}
                  >
                    {d.count}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 border-t border-border pt-3 text-[11px] text-text-secondary">
            前置测试通过 {overview.pretestPassed}/{overview.pretestTotal} 人
          </p>
        </div>
      </section>

      {/* 教师账号管理（仅管理员可见：创建/编辑/停用其他教师账号） */}
      <TeacherAdmin />

      {/* 学生管理（名册学生：专业→班级子夹→学生；学情统计复用评分详情口径；模拟中/安全风险标记同源课堂监控） */}
      <StudentAdmin />
    </TeacherShell>
  );
}

/** 五维能力雷达图（与条形图同源数据，轮廓直观 + 读数精确） */
function CompetencyRadar({ bars }: { bars: { dim: string; avg: number; max: number }[] }) {
  const size = 220;
  const cx = size / 2;
  const cy = size / 2 + 4;
  const r = 72;
  const n = bars.length;
  const point = (i: number, ratio: number) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + r * ratio * Math.cos(angle), cy + r * ratio * Math.sin(angle)] as const;
  };
  if (n === 0) return null;
  const alt = bars.map((b) => `${b.dim} ${b.avg}/${b.max}`).join("，");
  const valuePath = bars
    .map((b, i) => {
      const [x, y] = point(i, Math.max(0.05, b.max > 0 ? b.avg / b.max : 0));
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ") + " Z";
  return (
    <div>
      <p className="text-xs font-semibold text-text-secondary">五维能力雷达</p>
      <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto mt-2 w-full max-w-[230px]"
        role="img" aria-label={`五维能力雷达：${alt}`}>
        {[0.33, 0.66, 1].map((rr) => (
          <polygon key={rr}
            points={bars.map((_, i) => point(i, rr).join(",")).join(" ")}
            fill="none" stroke="#DCE4EA" strokeWidth="1" />
        ))}
        {bars.map((_, i) => {
          const [x, y] = point(i, 1);
          return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#DCE4EA" strokeWidth="1" />;
        })}
        <path d={valuePath} fill="rgba(10,143,152,0.14)" stroke="#0A8F98" strokeWidth="1.5" />
        {bars.map((b, i) => {
          const [x, y] = point(i, Math.max(0.05, b.max > 0 ? b.avg / b.max : 0));
          return <circle key={b.dim} cx={x} cy={y} r="2.5" fill="#0A8F98" />;
        })}
        {bars.map((b, i) => {
          const [x, y] = point(i, 1.24);
          const short = b.dim.length > 5 ? b.dim.slice(0, 4) : b.dim;
          return (
            <text key={b.dim} x={x} y={y} textAnchor="middle" dominantBaseline="middle"
              fontSize="9.5" fill="#66778A">
              {short}
            </text>
          );
        })}
      </svg>
      <p className="mt-1 text-center font-mono text-[10px] text-text-secondary">{alt}</p>
    </div>
  );
}

/** 水平条形图（含课程目标线 80%），与雷达图互补呈现精确读数 */
function BarChart({ title, bars }: { title: string; bars: { label: string; value: number; max: number }[] }) {
  return (
    <div>
      <p className="text-xs font-semibold text-text-secondary">{title}</p>
      <ul className="mt-3 space-y-3" role="img" aria-label={`${title}：${bars.map((b) => `${b.label} ${b.value}/${b.max}`).join("，")}`}>
        {bars.map((b) => {
          const pct = b.max > 0 ? Math.min(100, (b.value / b.max) * 100) : 0;
          return (
            <li key={b.label}>
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-text-secondary">{b.label}</span>
                <span className="font-mono text-[11px] text-text-secondary">
                  {b.value}<span className="opacity-50">/{b.max}</span>
                </span>
              </div>
              <div className="relative mt-1 h-2 overflow-hidden rounded-full bg-bg-page">
                <div
                  className={cn("h-full rounded-full", pct >= 80 ? "bg-teal-600" : pct >= 60 ? "bg-navy-700" : "bg-warning")}
                  style={{ width: `${Math.max(3, pct)}%` }}
                />
                <span className="absolute inset-y-0 border-l border-dashed border-text-secondary/50" style={{ left: "80%" }} aria-hidden />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
