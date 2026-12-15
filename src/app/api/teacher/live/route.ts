import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getAllUsers, getHistory, getStore, realMinutesOfSession } from "@/lib/server/store";
import { STATE_DEFS, studentCaseDisplay } from "@/lib/domain/case-data";

// GET：课堂实时监控（活动会话含完整会话卡要素 + 最近完成）
export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });

  const store = getStore();
  const live = [...store.sessions.values()].map((s) => {
    const stu = getAllUsers().find((u) => u.id === s.studentId);
    const lastEv = s.events[s.events.length - 1];
    return {
      id: s.id,
      studentName: stu?.name ?? "学生",
      caseVersionId: s.caseVersionId,
      caseTitle: studentCaseDisplay(s.caseId)?.title ?? "病例",
      status: s.status,
      stage: s.stage,
      state: s.currentState,
      stateTitle: STATE_DEFS.find((d) => d.code === s.currentState)?.title,
      simMinute: s.simMinute,
      vitals: s.vitals,
      prevVitals: s.prevVitals ?? null,
      condition: s.condition,
      tutorCount: s.tutor.length,
      maxTutorLevel: s.tutor.reduce((m, t) => Math.max(m, t.level), 0),
      safetyCount: s.safety.length,
      lastAction: lastEv ? { type: lastEv.type, simMinute: lastEv.simMinute, serverAt: lastEv.serverAt } : null,
      finalScore: s.score?.finalScore ?? null,
      /** 真实练习用时（分钟，已完成会话为 createdAt→completedAt；进行中为 null） */
      realMinutes: realMinutesOfSession(s),
      needsAttention: s.condition === "shock" || s.tutor.some((t) => t.level === 3 && t.viewedAt === undefined) || s.safety.some((e) => e.severity === "critical"),
      riskReason: s.safety.length > 0
        ? `安全事件：${s.safety[s.safety.length - 1].title}`
        : s.condition === "shock"
          ? "患者处于休克状态"
          : s.tutor.some((t) => t.level === 3)
            ? "存在 L3 级纠偏提示"
            : null,
      interventions: s.tutor.filter((t) => t.source === "teacher").map((t) => ({
        id: t.id, level: t.level, reasonCode: t.reasonCode, teacherName: t.teacherName ?? "教师", at: t.at,
      })),
      pausedBy: s.pausedBy ?? null,
      eventSeq: s.events.length,
    };
  }).sort((a, b) => {
    if (a.needsAttention !== b.needsAttention) return a.needsAttention ? -1 : 1;
    if (a.status !== b.status) return a.status === "active" ? -1 : 1;
    return b.simMinute - a.simMinute;
  });

  const history = getHistory().map((h) => ({
    id: h.id, studentName: h.studentName, className: h.className, status: "completed" as const,
    caseTitle: h.caseTitle,
    finalScore: h.finalScore, simMinutes: h.simMinutes, realMinutes: h.realMinutes, safetyEvents: h.safetyEvents,
    competency: h.competency,
    completedAt: h.completedAt,
  }));

  // 课堂统计汇总（实时会话 + 历史种子）
  const activeSessions = live.filter((s) => s.status === "active");
  const completedLiveCount = live.filter((s) => s.status === "completed").length;
  const scoredHistory = history.filter((h) => Number.isFinite(h.finalScore));
  const stats = {
    active: activeSessions.length,
    paused: live.filter((s) => s.status === "paused").length,
    attention: live.filter((s) => s.needsAttention).length,
    completedTotal: completedLiveCount + history.length,
    safetyTotal: live.reduce((n, s) => n + s.safetyCount, 0) + history.reduce((n, h) => n + h.safetyEvents.length, 0),
    avgScore: scoredHistory.length > 0
      ? Math.round(scoredHistory.reduce((n, h) => n + h.finalScore, 0) / scoredHistory.length)
      : null,
    avgMinute: activeSessions.length > 0
      ? Math.round(activeSessions.reduce((n, s) => n + s.simMinute, 0) / activeSessions.length)
      : null,
  };

  return NextResponse.json({ live, history, stats, serverTime: new Date().toISOString() });
}
