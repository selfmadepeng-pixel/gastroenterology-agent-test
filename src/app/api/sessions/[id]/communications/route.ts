import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { COMM_SCENARIOS } from "@/lib/domain/case-data";
import { advanceTime, appendEvent, newId } from "@/lib/domain/engine";
import { getSimProfile } from "@/lib/domain/sim-profiles";
import { buildPatientMessages, createLLMClient, invokeWithFallback } from "@/lib/server/llm";
import { commScenariosAllowed, commVoiceFor } from "@/lib/server/comm-prompt";
import { postActionPipeline } from "@/lib/server/session-service";

// GET：沟通场景目录（学生在阶段内可见；告知要点/家属追问可按病例档案覆盖口径）
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在" }, { status: 404 });
  // 病例白名单过滤（档案 comm.scenarioIds）：白名单外场景不下发告知面板
  const scenarioOverrides = getSimProfile(s.caseId)?.comm?.scenarios;
  const visible = COMM_SCENARIOS.filter((c) => commScenariosAllowed(s.caseId, [c.id]).length > 0);
  return NextResponse.json({
    scenarios: visible.map((c) => ({
      id: c.id, title: c.title, stageHint: c.stageHint,
      pointLabels: scenarioOverrides?.[c.id]?.pointLabels ?? c.pointLabels,
      completed: s.communications.some((r) => r.scenarioId === c.id),
    })),
  });
}

// POST：完成告知场景（覆盖要点 + 理解确认；家属由 LLM 生成追问回应）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束" }, { status: 400 });

  const body = (await request.json().catch(() => null)) as {
    scenarioId?: string; coveredPoints?: string[]; confirmedUnderstanding?: boolean; text?: string;
  } | null;
  const scenario = COMM_SCENARIOS.find((c) => c.id === body?.scenarioId);
  if (!scenario) return NextResponse.json({ error: "沟通场景不存在" }, { status: 400 });
  // 病例白名单门禁：白名单外场景（本病例已删除的告知场景）不允许提交
  if (commScenariosAllowed(s.caseId, [scenario.id]).length === 0) {
    return NextResponse.json({ error: "本病例不包含该告知场景" }, { status: 409 });
  }
  const text = (body?.text ?? "").trim();
  if (text.length < 10) return NextResponse.json({ error: "请填写你向家属说明的内容（至少 10 字）" }, { status: 400 });

  const validPoints = (body?.coveredPoints ?? []).filter((p) => scenario.requiredPoints.includes(p));
  advanceTime(s, 8);

  s.communications.push({
    scenarioId: scenario.id, at: s.simMinute, coveredPoints: validPoints,
    confirmedUnderstanding: !!body?.confirmedUnderstanding, studentText: text,
  });
  appendEvent(s, "COMMUNICATION_COMPLETED", {
    scenarioId: scenario.id, title: scenario.title, coveredPoints: validPoints,
    confirmedUnderstanding: !!body?.confirmedUnderstanding,
  });

  // 学生告知内容进入对话流，家属给出追问/回应（LLM 或模板）
  s.dialogue.push({ id: newId("msg"), role: "student", content: `【${scenario.title}】${text}`, at: s.simMinute });
  // 家属追问：病例档案可整句覆盖（如术后告知的病例特异追问）；否则沿用默认文案并按病例家属口吻替换称谓
  const scenarioOver = getSimProfile(s.caseId)?.comm?.scenarios?.[scenario.id];
  const kin = commVoiceFor(s.caseId).kin;
  const familyQ = scenarioOver?.familyQuestion
    ?? (kin === "我妈" ? scenario.familyQuestions[0] : scenario.familyQuestions[0].replaceAll("我妈", kin));
  const client = createLLMClient(request);
  const { text: familyReply, source } = await invokeWithFallback(
    client,
    buildPatientMessages(s, `(完成「${scenario.title}」告知后)${familyQ}`, "family"),
    () => `${familyQ}（听了你的说明，${body?.confirmedUnderstanding ? "家属点头表示理解并签署了知情同意" : "家属仍有些疑虑，希望你再解释清楚一些"}）`,
  );
  s.dialogue.push({ id: newId("msg"), role: "family", content: familyReply, at: s.simMinute });

  const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
  return NextResponse.json({
    completed: true, scenarioId: scenario.id, coveredPoints: validPoints,
    missedPoints: scenario.requiredPoints.filter((p) => !validPoints.includes(p)),
    familyReply, replySource: source, tutor, snapshot,
  });
}
