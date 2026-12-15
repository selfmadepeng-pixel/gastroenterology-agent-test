import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { CASE_PRELEARNING, PRETEST_PASS_SCORE } from "@/lib/domain/case-prelearning";
import { getStore } from "@/lib/server/store";

// GET：批量下发各病例前置知识测试状态（首页病例卡 / catalog / 病例库门禁展示用）
// 返回 { passScore, states: { [caseId]: { total, bestScore, passed, attempts, lastScore } } }
export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const store = getStore();
  const states: Record<string, { total: number; bestScore: number | null; passed: boolean; attempts: number; lastScore: number | null }> = {};
  for (const [caseId, pl] of Object.entries(CASE_PRELEARNING)) {
    const key = `${user.id}:${caseId}`;
    const best = store.pretestBest.get(key) ?? null;
    const meta = store.pretestMeta.get(key) ?? null;
    states[caseId] = {
      total: pl.quiz.length,
      bestScore: best,
      passed: best !== null && best >= PRETEST_PASS_SCORE,
      attempts: meta?.attempts ?? 0,
      lastScore: meta?.lastScore ?? null,
    };
  }
  return NextResponse.json({ passScore: PRETEST_PASS_SCORE, states });
}
