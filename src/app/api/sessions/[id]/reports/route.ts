import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import {
  advanceTime, appendEvent, commGapsForSession, latestDiagnosis, newId, transitionIfNeeded,
} from "@/lib/domain/engine";
import {
  evolutionText, judgeDiagnosisCorrect, matchPlanTreatments, parseSeverityText,
  REPORT_STAGE, STAGE_ADVICE, validateReport,
} from "@/lib/domain/reports";
import { ORDER_CATALOG, TREATMENT_CATALOG } from "@/lib/domain/case-data";
import { getSimProfile, type SimProfile } from "@/lib/domain/sim-profiles";
import type { DiagnosisRecord, Session, StageCode, StageReport, StageReportType } from "@/lib/domain/types";
import { buildSnapshot } from "@/lib/server/session-service";
import { commVoiceFor, pushCommPromptForAllowed } from "@/lib/server/comm-prompt";

type Body = {
  type: StageReportType | "workup_done";
  content?: Record<string, string>;
};

function pushSystemMessage(s: Session, content: string) {
  s.dialogue.push({ id: newId("msg"), role: "system", content, at: s.simMinute });
}

// 明确诊断报告 → 结构化诊断记录同步（双通道桥接）：
// 评分明细（TG18 分级/最终诊断/鉴别诊断）以 DiagnosisRecord 为准，而学生通常在
// 明确诊断报告中以文本书写。此处把报告文本同步为一条结构化版本（与最新记录一致时跳过，
// 避免版本膨胀；既有版本的鉴别诊断与证据链向前继承）。
// 鉴别诊断自由文本解析：每行一条「诊断名：依据」（支持换行/中文分号分隔，冒号/破折号区分名与依据）
function parseDifferentialLines(text: string): { name: string; basis: string }[] {
  return text
    .split(/[\n；;]/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.search(/[:：]|——/);
      if (idx < 0) return { name: line, basis: "" };
      const sepLen = line.startsWith("——", idx) ? 2 : 1;
      return { name: line.slice(0, idx).trim(), basis: line.slice(idx + sepLen).trim() };
    })
    .filter((d) => d.name.length > 0)
    .slice(0, 5);
}

// 鉴别诊断兜底提取：专用字段为空时，从「明确诊断 / 诊断依据」正文识别两种常见书写——
// ①「鉴别诊断：A——依据；B——依据」锚点段落；②「需与 A、B 鉴别」句式。
// 名称 sanity 过滤（2–20 字、非否定/章节标题），防止把正文其他段落误判为鉴别条目。
function extractReportDifferentials(content: Record<string, string>): { name: string; basis: string }[] {
  const direct = parseDifferentialLines(content.differentials ?? "");
  if (direct.length > 0) return direct;
  const sane = (name: string) =>
    name.length >= 2 && name.length <= 20 && !name.includes("。")
    && !/不足|暂无|不考虑|无需|^处理|^治疗|^依据|^检查|^病史|^查体|^诊断/.test(name);
  const merged = `${content.diagnosis ?? ""}\n${content.basis ?? ""}`;
  const anchor = /鉴别诊断[:：]([\s\S]+)/.exec(merged);
  if (anchor) {
    const items = parseDifferentialLines(anchor[1]).filter((d) => sane(d.name));
    if (items.length > 0) return items;
  }
  const withMatch = /与([^\n。；;]{2,60}?)相?鉴别/.exec(merged);
  if (!withMatch) return [];
  return withMatch[1]
    .split(/[、，,]|和/)
    .map((n) => n.trim())
    .filter(sane)
    .slice(0, 5)
    .map((name) => ({ name, basis: "" }));
}

function syncDiagnosisFromReport(s: Session, content: Record<string, string>, prof: SimProfile | null): void {
  const dxText = (content.diagnosis ?? "").trim();
  if (dxText.length < 2) return;
  const severity = parseSeverityText(`${content.severity ?? ""}；${dxText}`, prof);
  const reportDdx = extractReportDifferentials(content);
  const last = latestDiagnosis(s);
  if (last && last.primary.trim() === dxText && last.severity === severity && reportDdx.length === 0) return;
  const rec: DiagnosisRecord = {
    id: newId("dx"), at: s.simMinute, primary: dxText, severity,
    etiology: last?.etiology ?? "",
    differentials: reportDdx.length > 0 ? reportDdx.map((d) => d.name) : (last?.differentials ?? []),
    differentialItems: reportDdx.length > 0 ? reportDdx : (last?.differentialItems ?? []),
    evidence: last?.evidence ?? [],
    correct: judgeDiagnosisCorrect(dxText, prof),
  };
  s.diagnoses.push(rec);
  appendEvent(s, "DIAGNOSIS_SUBMITTED", {
    diagnosisId: rec.id, primary: rec.primary, severity: rec.severity, correct: rec.correct,
    differentials: rec.differentials, evidence: rec.evidence, version: s.diagnoses.length, viaReport: true,
  });
}

// 治疗方案定稿 → 文本提及的措施自动转为医嘱执行记录（书写即执行）：
// 评分明细（液体复苏/抗感染/ERCP 时机/治疗优先级）与安全红线（感染源控制）均以
// s.treatments 执行记录为准；仅在方案定稿（通过或第二轮结束）时按全部方案文本的并集执行，
// 未获认可的第一轮方案不执行（保持"方案不完善→病情演化"的因果一致）。
// 禁忌项（吗啡）绝不从文本自动执行。同批医嘱记入同一虚拟分钟。
function executePlanTreatments(s: Session, planText: string): string[] {
  const executed: string[] = [];
  for (const id of matchPlanTreatments(planText)) {
    const def = TREATMENT_CATALOG.find((t) => t.id === id);
    if (!def || def.kind === "contraindicated") continue;
    if (def.requiresDiagnosis && !latestDiagnosis(s)) continue;
    if (s.treatments.some((t) => t.treatmentId === id)) continue;
    s.treatments.push({ treatmentId: id, at: s.simMinute });
    appendEvent(s, "TREATMENT_ORDERED", {
      treatmentId: id, name: def.name, layer: def.layer, kind: def.kind, viaPlan: true,
    });
    executed.push(def.name);
  }
  if (executed.length > 0) advanceTime(s, 0); // 刷新病情相位与体征（不消耗虚拟时间）
  return executed;
}

function advanceStage(s: Session, to: StageCode) {
  s.stage = to;
  appendEvent(s, "STAGE_ADVANCED", { to });
  pushSystemMessage(s, STAGE_ADVICE[to]);
  transitionIfNeeded(s, "stage");
}

// POST：环节报告提交 / 环节推进（五环节流程的唯一入口）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束" }, { status: 409 });

  // 通用临床推演档案（扩展病例）；AOSC 为 null（走深度引擎专属目录/关键词）
  const prof = getSimProfile(s.caseId);
  const orderCatalog = prof ? prof.orders : ORDER_CATALOG;

  const body = (await request.json()) as Body;
  const content = body.content ?? {};

  // ---- 辅助检查 → 诊断：无报告，仅环节推进（需已开立足够必查项目） ----
  if (body.type === "workup_done") {
    if (s.stage !== "workup") {
      return NextResponse.json({ error: "当前环节无法执行此操作" }, { status: 409 });
    }
    // 必查门禁：按病例检查目录的 essential 项计数；通用病例阈值随其必查项数量（不超过 3）
    const essentials = orderCatalog.filter((o) => o.priority === "essential");
    const needEss = Math.min(3, essentials.length);
    const placedEss = essentials.filter((o) => s.orders.some((p) => p.orderId === o.id));
    if (placedEss.length < needEss) {
      return NextResponse.json({ error: `必查项目开立不足（已开 ${placedEss.length}/${needEss} 项），暂不能进入诊断环节` }, { status: 400 });
    }
    advanceStage(s, "diagnosis");
    return NextResponse.json({ snapshot: buildSnapshot(s), advancedTo: "diagnosis" });
  }

  // ---- 四类报告 ----
  const type = body.type as StageReportType;
  if (!REPORT_STAGE[type]) return NextResponse.json({ error: "未知报告类型" }, { status: 400 });
  if (REPORT_STAGE[type] !== s.stage) {
    return NextResponse.json({ error: "当前环节与该报告不匹配，请按流程推进" }, { status: 409 });
  }

  const round = type === "treatment_plan"
    ? s.reports.filter((r) => r.type === "treatment_plan").length + 1
    : 1;
  if (type === "treatment_plan" && round > 2) {
    return NextResponse.json({ error: "治疗方案最多提交两次" }, { status: 409 });
  }

  const evaluation = validateReport(type, content, prof);
  const report: StageReport = {
    id: newId("rpt"), type, round, at: s.simMinute, content, evaluation,
  };
  s.reports.push(report);
  appendEvent(s, "REPORT_SUBMITTED", { type, round, score: evaluation.score, pass: evaluation.pass });
  pushSystemMessage(s, `【报告反馈】${evaluation.comment}`);

  // 明确诊断报告：同步结构化诊断记录（双通道桥接，TG18/最终诊断/鉴别诊断按结构化口径计分）
  if (type === "confirmed_diagnosis") syncDiagnosisFromReport(s, content, prof);

  // ---- 治疗方案：两轮迭代机制 ----
  if (type === "treatment_plan") {
    if (!evaluation.pass && round === 1) {
      // 不完善/错误 → 病情演化 → 允许第二次提交（方案未获认可，措施尚未执行）
      advanceTime(s, 30);
      transitionIfNeeded(s, "evolution");
      pushSystemMessage(s, `【病情演化】${evolutionText(1, prof)}`);
      // 第 1 次方案后：家属主动追问危重程度与引流手术风险（引导完成危重告知与 ERCP 知情同意）
      pushCommPromptForAllowed(s, "plan_round1_done", [
        { id: "critical_notice", role: "family", content: `医生，${commVoiceFor(s.caseId).kin}这个病到底有多危险？会不会有生命危险？我们想听实话。` },
        { id: "ercp_consent", role: "family", content: `做这个${commVoiceFor(s.caseId).procedure}风险大不大？有没有别的办法？我们商量一下再签字。` },
      ]);
      return NextResponse.json({ snapshot: buildSnapshot(s), report, needRetry: true, commGaps: commGapsForSession(s) });
    }
    // 通过 或 第二轮结束 → 方案定稿：文本提及的措施自动转为医嘱执行（AOSC 深度引擎）
    let autoExecuted: string[] = [];
    if (!prof) {
      const allPlans = s.reports
        .filter((r) => r.type === "treatment_plan")
        .map((r) => r.content.plan ?? "")
        .join("；");
      autoExecuted = executePlanTreatments(s, allPlans);
      if (autoExecuted.length > 0) {
        pushSystemMessage(s, `【医嘱执行】已按治疗方案执行：${autoExecuted.join("、")}。`);
      }
    }
    // 第 1 次方案即通过：同样在进入转归观察前给出危重/知情同意引导（第 2 次提交时该触发已幂等跳过）
    if (round === 1) {
      pushCommPromptForAllowed(s, "plan_round1_done", [
        { id: "critical_notice", role: "family", content: `医生，${commVoiceFor(s.caseId).kin}这个病到底有多危险？会不会有生命危险？我们想听实话。` },
        { id: "ercp_consent", role: "family", content: `做这个${commVoiceFor(s.caseId).procedure}风险大不大？有没有别的办法？我们商量一下再签字。` },
      ]);
    }
    if (!evaluation.pass) pushSystemMessage(s, evolutionText(2, prof));
    // 转归观察窗（T+30min 复评）：按实际治疗覆盖度分流——复苏+抗感染+源控制齐备 → 好转相位，
    // 否则病情继续进展。引用复评后的真实体征值，先观察转归再进入复盘。
    advanceTime(s, 30);
    // 好转相位判定：AOSC=复苏+抗感染+源控制齐备；通用病例=恶化窗口内实施有效治疗（computeCondition 同口径）
    const recovering = s.condition === "recovering";
    const v = s.vitals;
    const vitalsText = `体温 ${v.tempC.toFixed(1)}℃、心率 ${Math.round(v.hr)} 次/分、血压 ${Math.round(v.sbp)}/${Math.round(v.dbp)} mmHg、尿量 ${Math.round(v.urineMlH)} ml/h`;
    const outcomeText = recovering
      ? prof
        ? `【病情转归】T+${s.simMinute}min 复评：${vitalsText}。经治疗，生命体征趋于平稳，治疗有效。`
        : `【病情转归】T+${s.simMinute}min 复评：${vitalsText}。引流管见脓性胆汁引出——复苏有效，感染源已控制，生命体征趋于平稳，治疗有效。`
      : prof
        ? `【病情转归】T+${s.simMinute}min 复评：${vitalsText}。病情未见好转——请对照治疗缺口复盘分析。`
        : `【病情转归】T+${s.simMinute}min 复评：${vitalsText}。血压仍低，感染源未控制，病情仍在进展——请对照治疗缺口（复苏/抗感染/源控制）复盘分析。`;
    pushSystemMessage(s, outcomeText);
    s.outcomeNote = { recovering, text: outcomeText, at: s.simMinute };
    // 第 2 次治疗定稿后：家属追问术后注意事项与出院安排（无论是否好转均触发，引导完成术后/引流告知与出院宣教）；
    // 第 1 次即通过且好转的（无第 2 轮），同样在转归后触发——同一 triggerKey 幂等，只弹一次。
    // 通用病例同口径触发（此前仅 AOSC），好转文案按病例档案家属口吻生成。
    if (round === 2 || recovering) {
      const kin = commVoiceFor(s.caseId).kin;
      const outcomeMsg = recovering
        ? prof
          ? `医生，${kin}现在好多了，后面还要注意什么？什么时候能出院？`
          : "医生，引流管里的东西看着好多了，后面还要注意什么？什么时候能出院？"
        : "医生，治疗都做了，后面病情会怎么发展？我们家属还需要注意什么？";
      pushCommPromptForAllowed(s, "treatment_outcome", [
        { id: "postop", role: "family", content: outcomeMsg },
        { id: "discharge", role: "family", content: outcomeMsg },
      ]);
    }
    // 延迟结算：进入 done 环节但不立即评分——学生可在转归观察窗内完成术后告知/出院宣教与病历，
    // 点击「生成评估报告 · 进入复盘」经 /complete 统一结算。
    advanceStage(s, "done");
    return NextResponse.json({
      snapshot: buildSnapshot(s), report, advancedTo: "done", autoExecuted,
      outcome: { recovering, text: outcomeText }, commGaps: commGapsForSession(s),
    });
  }

  // ---- 其余报告：反馈后进入下一环节 ----
  const next: Record<string, StageCode> = {
    inquiry_report: "exam",
    prelim_diagnosis: "workup",
    confirmed_diagnosis: "treatment",
  };
  advanceStage(s, next[type]);
  advanceTime(s, 5);
  // 提交初步诊断后：患者主动询问检查目的与必要性（引导完成辅助检查知情告知）
  if (type === "prelim_diagnosis") {
    pushCommPromptForAllowed(s, "prelim_dx_submitted", [
      { id: "workup_inform", role: "patient", content: "医生，这些检查都是查什么的？都得做吗？" },
    ]);
  }
  // 阶段结束后的人文关怀遗漏类别反馈（类别级粒度；完整标准与得分仅在复盘展示）
  return NextResponse.json({ snapshot: buildSnapshot(s), report, advancedTo: s.stage, commGaps: commGapsForSession(s) });
}
