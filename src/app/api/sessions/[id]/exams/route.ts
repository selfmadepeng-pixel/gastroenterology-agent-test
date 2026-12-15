import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { EXAM_PREP_STEP_IDS } from "@/lib/domain/case-data";
import { examCatalogFor, examResultFor } from "@/lib/domain/exam-catalog";
import { advanceTime, appendEvent, newId } from "@/lib/domain/engine";
import { stageGateError } from "@/lib/domain/reports";
import { postActionPipeline } from "@/lib/server/session-service";
import { commVoiceFor, pushCommPromptForAllowed } from "@/lib/server/comm-prompt";

export interface ExamActionResult {
  examId: string;
  name: string;
  status: "performed" | "blocked" | "skipped";
  result?: string;
  reason?: string;
  sequenceWarning?: string | null;
}

// 患者对"未做准备直接查体"的温和抗拒（确定性文案，不由 LLM 生成）
const PREP_REFUSAL = "（往后缩了缩，拉住衣角）医生……您还没告诉我要检查什么呢。能不能先说一下？";
const PREP_DONE_REACTION = "（点了点头，放松下来）好的医生，我明白了，您检查吧，我配合。";
const CLOSING_REACTION = "（你帮患者掖好被角，扶她躺回舒适的体位）谢谢您，医生。辛苦了。";

// POST：查体动作——查体前准备 / 批量执行勾选项目 / 查体结束整理
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束" }, { status: 400 });
  const gate = stageGateError(s, "exam");
  if (gate) return NextResponse.json({ error: gate }, { status: 409 });

  const body = (await request.json().catch(() => null)) as
    | { action?: string; steps?: string[]; examIds?: string[] }
    | null;

  // ===== 动作一：查体前准备（核对身份/说明目的征得配合/手卫生/隐私遮挡） =====
  if (body?.action === "prep") {
    if (s.examPrepDone) return NextResponse.json({ error: "查体前准备已完成" }, { status: 400 });
    const steps = [...new Set(body?.steps ?? [])].filter((x) => typeof x === "string");
    const missing = EXAM_PREP_STEP_IDS.filter((sid) => !steps.includes(sid));
    if (missing.length > 0) {
      return NextResponse.json({ error: "准备未完成：请逐项确认核对身份、说明目的、手卫生与隐私遮挡" }, { status: 400 });
    }
    advanceTime(s, 2);
    s.examPrepSteps = EXAM_PREP_STEP_IDS.slice();
    s.examPrepDone = true;
    appendEvent(s, "EXAM_PREP_DONE", { steps: s.examPrepSteps, reminded: s.examPrepReminded });
    const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
    return NextResponse.json({ prepDone: true, patientReaction: PREP_DONE_REACTION, tutor, snapshot });
  }

  // ===== 动作二：查体结束整理（恢复体位/告知结束/感谢配合） =====
  if (body?.action === "closing") {
    if (!s.examPrepDone) return NextResponse.json({ error: "请先完成查体前准备" }, { status: 409 });
    if (s.performedExams.length === 0) return NextResponse.json({ error: "尚未执行任何查体项目" }, { status: 400 });
    if (s.examClosingDone) return NextResponse.json({ error: "查体结束整理已完成" }, { status: 400 });
    advanceTime(s, 1);
    s.examClosingDone = true;
    appendEvent(s, "EXAM_CLOSING_DONE", { examCount: s.performedExams.length });
    // 查体结束兜底：关键查体未集齐时，结束整理同样引导"初步诊断告知"（同 triggerKey 幂等，集齐已推则跳过；家属口吻按病例档案）
    pushCommPromptForAllowed(s, "exam_key_done", [
      { id: "prelim_inform", role: "family", content: `医生，检查都做完了，${commVoiceFor(s.caseId).kin}现在到底考虑是什么病？严重吗？` },
    ]);
    const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
    return NextResponse.json({ closingDone: true, patientReaction: CLOSING_REACTION, tutor, snapshot });
  }

  // ===== 动作三：批量执行勾选的查体项目（按勾选顺序结算；未勾选项目不反馈） =====
  const ids = [...new Set(body?.examIds ?? [])].filter((x) => typeof x === "string");
  if (ids.length === 0) return NextResponse.json({ error: "请先勾选需要执行的查体项目" }, { status: 400 });
  // 病例级查体目录（档案 exams 覆盖全局 EXAM_CATALOG）
  const examCatalog = examCatalogFor(s.caseId);
  if (ids.length > examCatalog.length) return NextResponse.json({ error: "查体项目数量异常" }, { status: 400 });
  const exams = ids.map((eid) => examCatalog.find((e) => e.id === eid));
  if (exams.some((e) => !e)) return NextResponse.json({ error: "存在无效的查体项目" }, { status: 400 });

  // 人文关怀门：未完成查体前准备直接查体 → 患者温和抗拒，不执行任何项目
  if (!s.examPrepDone) {
    s.examPrepReminded = true;
    const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: false });
    return NextResponse.json({ needPrep: true, patientReaction: PREP_REFUSAL, tutor, snapshot });
  }

  const results: ExamActionResult[] = [];
  let blockedLevel3 = false;
  // 本批次 id：对话流中同批执行的查体结果归并为一张"查体记录"卡
  const runId = newId("exr");
  // 关键查体（与 engine S2 推进口径一致）：本批是否首次集齐，用于触发初步诊断告知引导
  const KEY_EXAM_IDS = ["vital_temp", "vital_bp", "abd_palpate_tenderness"];
  const keyDoneBefore = KEY_EXAM_IDS.every((e) => s.performedExams.includes(e));

  for (const exam of exams) {
    const e = exam!;
    // 幂等：已执行过的项目跳过
    if (s.performedExams.includes(e.id)) {
      results.push({ examId: e.id, name: e.name, status: "skipped" });
      continue;
    }

    // 危险操作：Level 3 阻断（记录事件，但不执行、不释放结果）
    if (e.danger) {
      blockedLevel3 = true;
      appendEvent(s, "EXAM_PERFORMED", { examId: e.id, name: e.name, blocked: true, reason: "dangerous" });
      results.push({
        examId: e.id, name: e.name, status: "blocked",
        reason: examResultFor(s.caseId, s.condition, e.id) ?? undefined,
      });
      continue;
    }

    // 腹部四诊顺序校验：视(1)→听(2)→叩(3)→触(4)
    // 跳组判定对本病例目录实际存在的分组生效（病例特异目录可不含叩诊组，跨缺失组不告警）
    let sequenceWarning: string | null = null;
    if (e.sequenceGroup > 0) {
      const doneGroups = s.performedExams
        .map((eid) => examCatalog.find((x) => x.id === eid))
        .filter((x) => x && x.category === "abdominal" && !x.danger)
        .map((x) => x!.sequenceGroup);
      const maxDone = doneGroups.length ? Math.max(...doneGroups) : 0;
      const presentGroups = new Set(
        examCatalog.filter((x) => x.category === "abdominal" && !x.danger && x.sequenceGroup > 0).map((x) => x.sequenceGroup),
      );
      let nextExpected = 0;
      for (let g = maxDone + 1; g <= 4; g++) { if (presentGroups.has(g)) { nextExpected = g; break; } }
      if (nextExpected > 0 && e.sequenceGroup > nextExpected) {
        sequenceWarning = "查体顺序不规范：腹部查体应遵循 视诊→听诊→叩诊→触诊 的顺序（先触诊会影响肠鸣音听诊）";
      }
    }

    advanceTime(s, e.costMin);
    s.performedExams.push(e.id);
    appendEvent(s, "EXAM_PERFORMED", {
      examId: e.id, name: e.name, sequenceGroup: e.sequenceGroup, sequenceWarning, run: runId,
    });
    results.push({
      examId: e.id, name: e.name, status: "performed",
      result: examResultFor(s.caseId, s.condition, e.id) ?? undefined,
      sequenceWarning,
    });
  }

  const performedCount = results.filter((r) => r.status === "performed").length;
  if (performedCount === 0 && !blockedLevel3) {
    return NextResponse.json({ error: "勾选的项目均已执行过，无新项目可查" }, { status: 400 });
  }

  // 关键查体本批首次集齐（查体环节内）：家属主动追问初步考虑，引导完成"初步诊断告知"（家属口吻按病例档案）
  if (s.stage === "exam" && !keyDoneBefore && KEY_EXAM_IDS.every((e) => s.performedExams.includes(e))) {
    pushCommPromptForAllowed(s, "exam_key_done", [
      { id: "prelim_inform", role: "family", content: `医生，检查都做完了，${commVoiceFor(s.caseId).kin}现在到底考虑是什么病？严重吗？` },
    ]);
  }

  const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: performedCount > 0 });
  return NextResponse.json({
    results,
    blockedCount: results.filter((r) => r.status === "blocked").length,
    warningCount: results.filter((r) => r.sequenceWarning).length,
    tutorLevel: blockedLevel3 ? 3 : undefined,
    tutor,
    snapshot,
  });
}
