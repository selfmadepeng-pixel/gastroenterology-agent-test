import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getAllUsers, getHistory, getStore, realMinutesOfSession } from "@/lib/server/store";
import { STATE_DEFS } from "@/lib/domain/case-data";
import { RUBRIC_VERSION } from "@/lib/domain/rubric-data";
import type { Session } from "@/lib/domain/types";

/** 统一评分配置：能力维度数量与名称唯一来源（rubric v2.0 五维），禁止在接口/图表中另行写死 */
const COMPETENCY_DIMS = RUBRIC_VERSION.competencyItems;

const CRITICAL_STATES = new Set(["S5", "S6", "S7B", "S8"]);
const WATCH_STATES = new Set(["S3", "S4"]);

function studentNameOf(s: Session): string {
  return getAllUsers().find((u) => u.id === s.studentId)?.name ?? s.studentId;
}

// GET：教学驾驶舱（风险工作台优先：危急学生 → 未处理安全事件 → 介入队列 → 班级完成 → 双视图评分 → 历史）
export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });

  const history = getHistory();
  const store = getStore();
  const live = [...store.sessions.values()];
  const running = live.filter((s) => s.status === "active" || s.status === "paused");

  // 完成率按“学生人数”口径：completed / enrolled 均为去重学生数。
  // （旧口径 completed 按会话数、enrolled 按学生数——同一学生完成多次会话会使分子大于分母，出现 102%。）
  const completedNames = new Set([
    ...history.map((h) => h.studentName),
    ...live.filter((s) => s.status === "completed").map((s) => studentNameOf(s)),
  ]);
  const enrolledNames = new Set([
    ...history.map((h) => h.studentName),
    ...live.map((s) => studentNameOf(s)),
  ]);
  const completed = completedNames.size;
  const allFinal = [...history.map((h) => h.finalScore), ...live.filter((s) => s.score).map((s) => s.score!.finalScore)];
  const avgScore = allFinal.length ? Math.round((allFinal.reduce((a, b) => a + b, 0) / allFinal.length) * 10) / 10 : 0;
  // 平均用时 = 真实练习用时均值（进入会话开始问诊 → 提交治疗方案结束练习）：
  // 历史种子 realMinutes + 实时已完成会话 createdAt→completedAt，不用虚拟时钟（simMinutes 仅作病情进度语义）
  const realPool = [
    ...history.map((h) => h.realMinutes),
    ...live.filter((s) => s.status === "completed")
      .map((s) => realMinutesOfSession(s))
      .filter((x): x is number => x !== null),
  ];
  const avgMin = realPool.length ? Math.round(realPool.reduce((a, b) => a + b, 0) / realPool.length) : 0;

  // ---------- 风险工作台 ----------
  const criticalStudents = running
    .filter((s) => CRITICAL_STATES.has(s.currentState) || WATCH_STATES.has(s.currentState) || s.safety.length > 0)
    .map((s) => ({
      sessionId: s.id,
      studentName: studentNameOf(s),
      state: s.currentState,
      stateTitle: STATE_DEFS.find((d) => d.code === s.currentState)?.title ?? s.currentState,
      simMinute: s.simMinute,
      paused: s.status === "paused",
      riskLevel: CRITICAL_STATES.has(s.currentState) || s.safety.some((e) => e.severity === "critical") ? "critical" : "watch",
      reason: s.safety.length > 0
        ? `已触发 ${s.safety.length} 项安全事件：${s.safety[s.safety.length - 1].title}`
        : `病情进入 ${s.currentState}（${STATE_DEFS.find((d) => d.code === s.currentState)?.title ?? ""}）`,
    }))
    .sort((a, b) => (a.riskLevel === b.riskLevel ? b.simMinute - a.simMinute : a.riskLevel === "critical" ? -1 : 1));

  const unresolvedSafety = running.flatMap((s) =>
    s.safety.map((e) => ({
      sessionId: s.id,
      studentName: studentNameOf(s),
      title: e.title,
      severity: e.severity,
      capScore: e.capScore ?? null,
      at: e.at,
    })),
  );

  const interventionQueue = running
    .map((s) => {
      const pending = s.tutor.filter((t) => t.viewedAt === undefined);
      if (pending.length === 0) return null;
      const latest = pending[pending.length - 1];
      return {
        sessionId: s.id,
        studentName: studentNameOf(s),
        level: latest.level,
        source: latest.source,
        reasonCode: latest.reasonCode,
        pendingCount: pending.length,
        at: latest.at,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.level - a.level);

  // 连接异常适配口径：教师暂停的会话视为"连接/进度异常待跟进"（无实时心跳数据源时的诚实近似）
  const connectionAnomalies = running.filter((s) => s.status === "paused").length;

  // ---------- 安全事件 KPI（不再是"类别数"） ----------
  const liveSafety = live.flatMap((s) => s.safety);
  const severeCount = liveSafety.filter((e) => e.severity === "critical").length
    + history.filter((h) => h.safetyEvents.length > 0).length; // 历史安全事件均触发封顶，按严重计
  const affectedStudents = new Set([
    ...live.filter((s) => s.safety.length > 0).map((s) => s.studentId),
    ...history.filter((h) => h.safetyEvents.length > 0).map((h) => h.studentName),
  ]).size;
  const typeCounts: Record<string, number> = {};
  for (const e of liveSafety) typeCounts[e.title] = (typeCounts[e.title] ?? 0) + 1;
  for (const h of history) for (const t of h.safetyEvents) typeCounts[t] = (typeCounts[t] ?? 0) + 1;
  const topTypes = Object.entries(typeCounts)
    .map(([title, count]) => ({ title, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  // ---------- 能力雷达评分（班级均值，历史数据 + 实时已完成会话合并；维度由统一评分配置驱动） ----------
  const scoredLive = live.filter((s) => s.score);
  const dimAcc: Record<string, number> = Object.fromEntries(COMPETENCY_DIMS.map((d) => [d.code, 0]));
  const LEGACY_KEY: Record<string, keyof (typeof history)[number]["competency"]> = {
    FLOW: "flow", KNOW: "know", DECIDE: "decide", THINK: "think", COMM: "comm",
  };
  let dimN = 0;
  for (const h of history) {
    for (const d of COMPETENCY_DIMS) {
      const key = LEGACY_KEY[d.code];
      if (key) dimAcc[d.code] += h.competency[key];
    }
    dimN += 1;
  }
  for (const s of scoredLive) {
    // 防御：内存中可能存在旧版评分结构（moduleView 口径）的已完成会话
    const dims = (s.score as { dimensions?: { code: string; score: number }[] } | null | undefined)?.dimensions ?? [];
    for (const d of dims) if (d.code in dimAcc) dimAcc[d.code] += d.score;
    if (dims.length > 0) dimN += 1;
  }
  // 无评分数据时返回 null：前端显示空态，不自动补出维度
  const competencyBars = dimN === 0
    ? null
    : COMPETENCY_DIMS.map((d) => ({
      dim: d.title,
      code: d.code.toLowerCase(),
      avg: Math.round((dimAcc[d.code] / dimN) * 10) / 10,
      max: d.maxPoints,
    }));

  // 注册学生数 = 历史（演示种子）与实时会话出现过的学生并集（去重，姓名口径）
  const enrolled = enrolledNames.size;

  return NextResponse.json({
    overview: {
      enrolled,
      completed,
      completionRate: enrolled > 0 ? Math.round((completed / enrolled) * 100) : 0,
      avgScore,
      avgMinutes: avgMin,
      activeNow: live.filter((s) => s.status === "active").length,
      pretestPassed: completed, // 演示口径：完成诊疗的学生均已通过该病前置知识测试
      pretestTotal: enrolled,
    },
    risk: {
      criticalStudents,
      unresolvedSafety,
      interventionQueue,
      connectionAnomalies,
    },
    safetyKpi: {
      severeCount,
      unresolvedCount: unresolvedSafety.length,
      affectedStudents,
      topTypes,
    },
    competencyBars,
    radar: (competencyBars ?? []).map((b) => ({ dim: b.dim, value: Math.round((b.avg / b.max) * 100), max: b.max })),
    safetyCounts: Object.entries(typeCounts).map(([title, count]) => ({ title, count })),
    recent: history.slice(0, 12),
    scoreDistribution: [
      { range: "<60", count: allFinal.filter((x) => x < 60).length },
      { range: "60-70", count: allFinal.filter((x) => x >= 60 && x < 70).length },
      { range: "70-85", count: allFinal.filter((x) => x >= 70 && x < 85).length },
      { range: "≥85", count: allFinal.filter((x) => x >= 85).length },
    ],
  });
}
