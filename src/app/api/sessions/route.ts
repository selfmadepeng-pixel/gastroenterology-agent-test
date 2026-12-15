import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getCasePrelearning, PRETEST_PASS_SCORE } from "@/lib/domain/case-prelearning";
import { studentCaseDisplay } from "@/lib/domain/case-data";
import { appendEvent } from "@/lib/domain/engine";
import { createSession, getStore } from "@/lib/server/store";
import { buildSnapshot } from "@/lib/server/session-service";

// GET：当前学生的会话列表（进行中 + 已完成含分数摘要）
export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const store = getStore();
  const mine = [...store.sessions.values()]
    .filter((s) => s.studentId === user.id)
    .map((s) => ({
      id: s.id,
      caseId: s.caseId,
      caseTitle: studentCaseDisplay(s.caseId)?.title ?? s.caseId,
      status: s.status,
      state: s.currentState,
      simMinute: s.simMinute,
      createdAt: s.createdAt,
      completedAt: s.completedAt ?? null,
      finalScore: s.score?.finalScore ?? null,
      capScore: s.score?.capScore ?? null,
      safetyCount: s.score?.safetyEvents.length ?? 0,
    }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return NextResponse.json({ sessions: mine });
}

// POST：创建会话（硬门禁：该病前置知识测试达标；锁定四版本）
export async function POST(request: NextRequest) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });

  const store = getStore();
  const body = (await request.json().catch(() => null)) as { caseId?: string; abandonActive?: boolean } | null;
  const caseId = typeof body?.caseId === "string" && body.caseId ? body.caseId : "case-aosc";

  // 幂等恢复：同一学生【同一病例】存在进行中/暂停会话 → 返回原会话（恢复不受测试门禁限制）。
  // 跨病例：绝不静默串会话（修复"有进行中会话时点任何病例都回到旧会话"）——返回 409 冲突，
  // 前端弹确认后带 abandonActive 重试：旧会话标记 aborted（不计分），再按新病例走门禁与创建。
  for (const s of store.sessions.values()) {
    if (s.studentId !== user.id || (s.status !== "active" && s.status !== "paused")) continue;
    if (s.caseId === caseId) {
      return NextResponse.json({ snapshot: buildSnapshot(s), resumed: true });
    }
    if (!body?.abandonActive) {
      return NextResponse.json(
        {
          error: "你有进行中的其他病例推演，开始新病例将结束当前推演（不计入成绩）",
          code: "ACTIVE_SESSION_EXISTS",
          activeSessionId: s.id,
          activeCaseId: s.caseId,
          activeCaseTitle: studentCaseDisplay(s.caseId)?.title ?? "另一病例",
          simMinute: s.simMinute,
        },
        { status: 409 },
      );
    }
    s.status = "aborted";
    s.completedAt = new Date().toISOString();
    appendEvent(s, "SESSION_PAUSED", { reason: "student_abandon_new_case", newCaseId: caseId }, user.name);
    break;
  }
  // 硬门禁：该病前置知识测试最好成绩须达标（登记了测试的病例才校验）
  if (getCasePrelearning(caseId)) {
    const pretestBest = store.pretestBest.get(`${user.id}:${caseId}`) ?? 0;
    if (pretestBest < PRETEST_PASS_SCORE) {
      return NextResponse.json(
        { error: "该病前置知识测试未通过，请先完成病例学习与前置知识测试", needPretest: true, caseId },
        { status: 403 },
      );
    }
  }
  try {
    const s = createSession(user.id, caseId);
    return NextResponse.json({ snapshot: buildSnapshot(s), resumed: false });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "创建会话失败" }, { status: 409 });
  }
}
