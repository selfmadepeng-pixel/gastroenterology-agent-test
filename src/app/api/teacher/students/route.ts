import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getRosterUsers, getStore, realMinutesOfSession } from "@/lib/server/store";
import { RUBRIC_VERSION } from "@/lib/domain/rubric-data";
import { studentCaseDisplay } from "@/lib/domain/case-data";
import { evaluateSafety } from "@/lib/domain/engine";
import type { Session } from "@/lib/domain/types";

// ============================================================
// 教师端学生管理：名册学生分组树（专业 → 班级子夹 → 学生）
// 每生带学情统计（复用评分详情口径：五维均值/均分/用时/安全事件）
// 与课堂监控同源的实时标记：模拟中（有活跃会话）/ 安全风险
// 安全事件口径：evaluateSafety 实时评估（与评分结算同源纯函数——进行中会话 s.safety 仅结算时写入，故统一走实时评估）
// ============================================================

const CRITICAL_STATES = new Set(["S5", "S6", "S7B", "S8"]);

function studentStats(sessions: Session[]) {
  const done = sessions.filter((s) => s.status === "completed" && s.score);
  const finals = done.map((s) => s.score!.finalScore);
  const reals = done
    .map((s) => realMinutesOfSession(s))
    .filter((x): x is number => x !== null);
  const safetyCount = sessions.reduce((n, s) => n + evaluateSafety(s).length, 0);
  // 五维均值（复用 rubric 五维口径；无完成会话时 null → 前端空态）
  const dims = done.length
    ? RUBRIC_VERSION.competencyItems.map((item) => {
        const vals = done
          .map((s) => s.score!.dimensions.find((d) => d.code === item.code)?.score)
          .filter((x): x is number => typeof x === "number");
        const avg = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
        return { code: item.code, title: item.title, avg };
      })
    : null;
  const lastDone = done
    .map((s) => s.completedAt)
    .filter((x): x is string => !!x)
    .sort()
    .pop();
  return {
    sessions: sessions.length,
    completed: done.length,
    avgScore: finals.length ? Math.round((finals.reduce((a, b) => a + b, 0) / finals.length) * 10) / 10 : null,
    bestScore: finals.length ? Math.max(...finals) : null,
    avgRealMinutes: reals.length ? Math.round(reals.reduce((a, b) => a + b, 0) / reals.length) : null,
    safetyCount,
    lastAt: lastDone ?? null,
    dims,
  };
}

export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });

  const store = getStore();
  const allSessions = [...store.sessions.values()];
  const students = getRosterUsers().map((u) => {
    const mine = allSessions.filter((s) => s.studentId === u.id);
    const active = mine
      .filter((s) => s.status === "active" || s.status === "paused")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const recentSessions = mine
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 3)
      .map((s) => ({
        id: s.id,
        caseTitle: studentCaseDisplay(s.caseId)?.title ?? s.caseId,
        status: s.status,
        finalScore: s.score?.finalScore ?? null,
        realMinutes: realMinutesOfSession(s),
        completedAt: s.completedAt ?? null,
        safetyCount: evaluateSafety(s).length,
      }));
    return {
      id: u.id,
      username: u.username,
      name: u.name,
      major: u.major ?? "",
      className: u.className ?? "",
      disabled: u.disabled ?? false,
      flags: {
        simulating: !!active,
        safetyRisk: !!active && (evaluateSafety(active).length > 0 || CRITICAL_STATES.has(active.currentState)),
      },
      active: active
        ? {
            sessionId: active.id,
            caseTitle: studentCaseDisplay(active.caseId)?.title ?? active.caseId,
            simMinute: active.simMinute,
            paused: active.status === "paused",
            state: active.currentState,
            safetyCount: evaluateSafety(active).length,
          }
        : null,
      stats: studentStats(mine),
      recentSessions,
    };
  });

  // 专业 → 班级子夹分组（保持名册顺序稳定）
  const majorOrder: string[] = [];
  const classOrder = new Map<string, string[]>();
  for (const st of students) {
    if (!majorOrder.includes(st.major)) majorOrder.push(st.major);
    const list = classOrder.get(st.major) ?? [];
    if (!list.includes(st.className)) list.push(st.className);
    classOrder.set(st.major, list);
  }
  const groups = majorOrder.map((major) => ({
    major,
    classes: (classOrder.get(major) ?? []).map((className) => {
      const list = students.filter((s) => s.major === major && s.className === className);
      return {
        className,
        students: list,
        summary: {
          total: list.length,
          simulating: list.filter((s) => s.flags.simulating).length,
          safetyRisk: list.filter((s) => s.flags.safetyRisk).length,
          practiced: list.filter((s) => s.stats.sessions > 0).length,
          avgScore: (() => {
            const vals = list.map((s) => s.stats.avgScore).filter((x): x is number => x !== null);
            return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
          })(),
        },
      };
    }),
  }));

  return NextResponse.json({
    groups,
    summary: {
      total: students.length,
      simulating: students.filter((s) => s.flags.simulating).length,
      safetyRisk: students.filter((s) => s.flags.safetyRisk).length,
      practiced: students.filter((s) => s.stats.sessions > 0).length,
    },
  });
}
