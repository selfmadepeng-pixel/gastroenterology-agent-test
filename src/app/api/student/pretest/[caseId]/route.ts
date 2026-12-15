import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getCasePrelearning, PRETEST_PASS_SCORE } from "@/lib/domain/case-prelearning";
import { getStore } from "@/lib/server/store";

// GET：获取该病前置知识测试题（不含答案）+ 当前学生测试状态
export async function GET(request: NextRequest, { params }: { params: Promise<{ caseId: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { caseId } = await params;
  const pl = getCasePrelearning(caseId);
  if (!pl) return NextResponse.json({ error: "该病例未登记前置知识测试" }, { status: 404 });

  const store = getStore();
  const key = `${user.id}:${caseId}`;
  const best = store.pretestBest.get(key) ?? null;
  const meta = store.pretestMeta.get(key) ?? null;
  return NextResponse.json({
    caseId,
    diseaseName: pl.diseaseName,
    passScore: PRETEST_PASS_SCORE,
    total: pl.quiz.length,
    bestScore: best,
    passed: best !== null && best >= PRETEST_PASS_SCORE,
    attempts: meta?.attempts ?? 0,
    lastScore: meta?.lastScore ?? null,
    questions: pl.quiz.map((q) => ({ id: q.id, stem: q.stem, options: q.options })),
  });
}

// POST：提交答案并判分（记最好成绩；可无限重测）
export async function POST(request: NextRequest, { params }: { params: Promise<{ caseId: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { caseId } = await params;
  const pl = getCasePrelearning(caseId);
  if (!pl) return NextResponse.json({ error: "该病例未登记前置知识测试" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { answers?: Record<string, number> } | null;
  if (!body?.answers) return NextResponse.json({ error: "缺少答案" }, { status: 400 });

  let correct = 0;
  const detail = pl.quiz.map((q) => {
    const chosen = body.answers?.[q.id];
    const ok = chosen === q.answerIndex;
    if (ok) correct += 1;
    return { id: q.id, correct: ok, answerIndex: q.answerIndex, explanation: q.explanation };
  });

  const store = getStore();
  const key = `${user.id}:${caseId}`;
  const prev = store.pretestBest.get(key) ?? 0;
  if (correct > prev) store.pretestBest.set(key, correct);
  const meta = store.pretestMeta.get(key);
  store.pretestMeta.set(key, {
    attempts: (meta?.attempts ?? 0) + 1,
    lastScore: correct,
    lastAt: new Date().toISOString(),
  });
  const bestScore = Math.max(prev, correct);

  return NextResponse.json({
    score: correct,
    total: pl.quiz.length,
    passScore: PRETEST_PASS_SCORE,
    passed: correct >= PRETEST_PASS_SCORE,
    bestScore,
    attempts: (meta?.attempts ?? 0) + 1,
    detail,
  });
}
