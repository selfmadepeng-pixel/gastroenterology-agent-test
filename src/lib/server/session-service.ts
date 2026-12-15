// ============================================================
// 会话服务：学生可见快照（字段白名单）+ 动作后处理管线
// 前端永不获得隐藏事实、未释放结果、评分规则全文。
// ============================================================
import { AOSC_IDENTITY, CASE_KNOWLEDGE_ROOT, CASE_TEMPLATES, INQUIRY_TOPICS, KNOWLEDGE_NODES, ORDER_CATALOG, STATE_DEFS, TREATMENT_CATALOG, studentCaseDisplay } from "../domain/case-data";
import { caseNavPath } from "../domain/course-nav";
import { examCatalogFor, examResultFor } from "../domain/exam-catalog";
import { getSimProfile } from "../domain/sim-profiles";
import { appendEvent, checkTutorTriggers, newId, transitionIfNeeded } from "../domain/engine";
import type { Session, TutorIntervention } from "../domain/types";
import { buildTutorMessages, createLLMClient, fallbackTutor, invokeWithFallback } from "./llm";
import type { NextRequest } from "next/server";

const KNOWLEDGE_TITLE_BY_CODE = new Map<string, string>(KNOWLEDGE_NODES.map((n) => [n.code, n.title]));

// 学生侧快照：仅白名单字段
export function buildSnapshot(s: Session) {
  // 通用临床推演模式：命中扩展病例档案则按档案解析 话题/检查/治疗/身份/查体目录与结果覆盖；
  // AOSC（prof=null）走深度引擎的 AOSC 专属目录与身份。
  // 查体目录经 examCatalogFor 解析：档案 exams 存在时整体替代全局 EXAM_CATALOG（病例特异查体项）。
  const prof = getSimProfile(s.caseId);
  const inquiryTopics = prof ? prof.inquiryTopics : INQUIRY_TOPICS;
  const orderCatalog = prof ? prof.orders : ORDER_CATALOG;
  const treatmentCatalog = prof ? prof.treatments : TREATMENT_CATALOG;
  const identity = prof ? prof.identity : AOSC_IDENTITY;
  const examCatalog = examCatalogFor(s.caseId);
  const examDefs = examCatalog.map((e) => ({
    id: e.id, name: e.name, category: e.category, subCategory: e.subCategory,
    method: e.method, core: !!e.core, danger: !!e.danger, costMin: e.costMin,
    performed: s.performedExams.includes(e.id),
  }));
  // 查体结果：从 EXAM_PERFORMED 事件派生（保持执行顺序），携带虚拟时间与批次 id，
  // 供对话流按时间线插入"查体记录"卡；被阻断（blocked）的尝试不产生结果。
  // 结果文本经 examResultFor 统一解析（examOverrides → 档案目录条目双相位文案 → 通用默认 / AOSC 双相位）。
  const examResults = s.events
    .filter((e) => e.type === "EXAM_PERFORMED" && e.payload.blocked !== true)
    .map((e) => {
      const id = String(e.payload.examId ?? "");
      const def = examCatalog.find((x) => x.id === id);
      if (!def) return null;
      const result = examResultFor(s.caseId, s.condition, id);
      if (result === null) return null;
      return {
        id,
        name: def.name,
        result,
        at: e.simMinute,
        run: String(e.payload.run ?? e.id),
      };
    })
    .filter(Boolean);

  const orders = s.orders.map((o) => {
    const def = orderCatalog.find((d) => d.id === o.orderId);
    if (!def) return null;
    return {
      orderId: o.orderId,
      name: def.name,
      priority: def.priority,
      placedAt: o.placedAt,
      released: o.released,
      releasedAt: o.releasedAt,
      result: o.released ? def.result : null,
      secondReleased: o.secondReleased ?? false,
      secondResult: o.secondReleased ? def.secondResult ?? null : null,
      group: def.group,
      source: def.source,
      analytes: o.released ? def.analytes ?? null : null,
      secondAnalytes: o.secondReleased ? def.secondAnalytes ?? null : null,
      viewed: o.viewed,
      etaMin: o.released ? 0 : Math.max(0, o.placedAt + def.releaseAfterMin - s.simMinute),
    };
  }).filter(Boolean);

  // 学生端中性展示口径（诊断前不泄露标准诊断名/标准主诉）；无映射时回退病例表原值
  const disp = studentCaseDisplay(s.caseId);
  // 乳酸门禁：仅当学生开立且回报血气+乳酸（AOSC 目录项 lactate_gas / 通用病例 blood_gas），
  // 或病情进入非基线相位（恶化强制回报）时才下发；防止高乳酸基线病例（如急性胰腺炎 5.1）在问诊阶段经体征条泄露检查结果。
  const lactateOrder = s.orders.find((o) => o.orderId === "lactate_gas" || o.orderId === "blood_gas");
  const lactateKnown = prof
    ? ((lactateOrder?.released ?? false) || s.condition !== "baseline")
    : ((lactateOrder?.released ?? false) || s.simMinute >= 180);

  return {
    id: s.id,
    status: s.status,
    state: s.currentState,
    stateVersion: s.stateVersion,
    stateTitle: STATE_DEFS.find((d) => d.code === s.currentState)?.title,
    stateHint: STATE_DEFS.find((d) => d.code === s.currentState)?.studentHint,
    caseId: s.caseId,
    caseTitle: disp?.title ?? CASE_TEMPLATES.find((c) => c.id === s.caseId)?.title ?? "临床思维推演",
    // 疾病导航路径（面包屑：消化系统疾病 / 一级分类 / 亚类 / 病例短名；病例短名为导航节点名，
    // 推演页内部病例名仍使用上方中性 caseTitle，不泄露标准诊断）
    casePath: caseNavPath(s.caseId, CASE_KNOWLEDGE_ROOT[s.caseId], (code) => KNOWLEDGE_TITLE_BY_CODE.get(code) ?? null),
    // 问诊阶段快捷提问（病例档案下发；null 时前端回退默认问题集）
    quickInquiry: prof?.quickInquiry ?? null,
    // 明确诊断是否做严重程度分级（档案 dx.noSeverity 关闭，如消化性溃疡；缺省 true 兼容既有病例）
    severityGrading: !(prof?.dx.noSeverity ?? false),
    // 并发症评估字段（仅 noSeverity 病例上有意义；档案 dx.noComplicationEval 进一步关闭）
    complicationEval: !(prof?.dx.noSeverity && prof.dx.noComplicationEval),
    // 治疗方案面板病例级提示文案（档案 planHint 下发；null 不展示）
    planHint: prof?.planHint ?? null,
    lactateKnown,
    markedMessageIds: s.events
      .filter((e) => e.type === "EVIDENCE_MARKED")
      .map((e) => String(e.payload.messageId ?? ""))
      .filter(Boolean),
    simMinute: s.simMinute,
    condition: s.condition,
    // 乳酸门禁同步作用于数值下发：未可见时置 null，防止经 devtools/网络面板泄露基线值
    vitals: lactateKnown ? s.vitals : { ...s.vitals, lactate: null },
    prevVitals: s.prevVitals ? (lactateKnown ? s.prevVitals : { ...s.prevVitals, lactate: null }) : null,
    vitalsUpdatedAt: s.vitalsUpdatedAt ?? 0,
    versions: {
      caseVersionId: s.caseVersionId,
      rubricVersionId: s.rubricVersionId,
      knowledgeReleaseId: s.knowledgeReleaseId,
      promptVersionId: s.promptVersionId,
    },
    pausedBy: s.pausedBy ?? null,
    stage: s.stage,
    reports: s.reports,
    patient: { name: identity.name, sex: identity.sex, age: identity.age, chiefComplaint: disp?.chiefDisplay ?? identity.chiefComplaint },
    askedTopics: s.askedTopics,
    examPrepDone: s.examPrepDone ?? false,
    examPrepSteps: s.examPrepSteps ?? [],
    examClosingDone: s.examClosingDone ?? false,
    topicCoverage: {
      A: { asked: inquiryTopics.filter((t) => t.tier === "A" && s.askedTopics.includes(t.id)).length, total: inquiryTopics.filter((t) => t.tier === "A").length },
      B: { asked: inquiryTopics.filter((t) => t.tier === "B" && s.askedTopics.includes(t.id)).length, total: inquiryTopics.filter((t) => t.tier === "B").length },
    },
    exams: examDefs,
    examResults,
    orders,
    diagnoses: s.diagnoses,
    treatments: s.treatments.map((t) => {
      const def = treatmentCatalog.find((c) => c.id === t.treatmentId);
      return { id: t.treatmentId, name: def?.name, layer: def?.layer, at: t.at, effectNote: def?.effectNote };
    }),
    communications: s.communications,
    note: s.note,
    dialogue: s.dialogue,
    tutor: s.tutor,
    safety: s.safety,
    evidence: buildEvidence(s),
    lastEventSeq: s.events.length,
    completedAt: s.completedAt,
    commPrompt: s.commPrompt ?? null,
    outcomeNote: s.outcomeNote ?? null,
  };
}

// 证据时间线（学生可见证据板）：从事件流提取，每条带 eventId 与虚拟时间戳
type EvidenceItem = {
  eventId: string;
  category: "history" | "exam" | "result" | "diagnosis" | "treatment" | "communication" | "note" | "report" | "marked";
  label: string;
  detail?: string;
  at: number;
};

function buildEvidence(s: Session): EvidenceItem[] {
  const inquiryTopics = getSimProfile(s.caseId)?.inquiryTopics ?? INQUIRY_TOPICS;
  const items: EvidenceItem[] = [];
  for (const ev of s.events) {
    const p = ev.payload as Record<string, unknown>;
    switch (ev.type) {
      case "FACT_REVEALED": {
        const topicId = typeof p.topicId === "string" ? p.topicId : "";
        const topicLabel = inquiryTopics.find((t) => t.id === topicId)?.label ?? topicId;
        items.push({
          eventId: ev.id, category: "history", at: ev.simMinute,
          label: `病史 · ${topicLabel}`,
          detail: p.actor === "family" ? "家属提供" : "患者自述",
        });
        break;
      }
      case "EXAM_PREP_DONE":
        items.push({
          eventId: ev.id, category: "exam", at: ev.simMinute,
          label: "查体前准备已完成",
          detail: "核对身份 · 说明目的征得配合 · 手卫生 · 隐私遮挡",
        });
        break;
      case "EXAM_CLOSING_DONE":
        items.push({
          eventId: ev.id, category: "exam", at: ev.simMinute,
          label: "查体结束整理已完成",
          detail: "恢复舒适体位 · 告知检查结束 · 感谢配合",
        });
        break;
      case "EXAM_PERFORMED":
        if (p.blocked) break;
        items.push({
          eventId: ev.id, category: "exam", at: ev.simMinute,
          label: `查体 · ${typeof p.name === "string" ? p.name : ""}`,
          detail: typeof p.sequenceWarning === "string" ? p.sequenceWarning : undefined,
        });
        break;
      case "RESULT_RELEASED":
        items.push({
          eventId: ev.id, category: "result", at: ev.simMinute,
          label: `检查回报 · ${typeof p.name === "string" ? p.name : ""}${p.second ? "（二次）" : ""}`,
        });
        break;
      case "DIAGNOSIS_SUBMITTED":
        items.push({
          eventId: ev.id, category: "diagnosis", at: ev.simMinute,
          label: `诊断 v${typeof p.version === "number" ? p.version : "?"} · ${typeof p.primary === "string" ? p.primary : ""}`,
          detail: p.correct === true ? "与参考诊断一致" : p.premature === true ? "依据不足时过早下诊断" : "与参考诊断不一致",
        });
        break;
      case "TREATMENT_ORDERED":
        items.push({
          eventId: ev.id, category: "treatment", at: ev.simMinute,
          label: `治疗 · ${typeof p.name === "string" ? p.name : ""}`,
          detail: p.contraindicated === true ? "禁忌操作" : undefined,
        });
        break;
      case "COMMUNICATION_COMPLETED":
        items.push({
          eventId: ev.id, category: "communication", at: ev.simMinute,
          label: `告知 · ${typeof p.title === "string" ? p.title : ""}`,
          detail: Array.isArray(p.coveredPoints) ? `覆盖 ${p.coveredPoints.length} 个要点` : undefined,
        });
        break;
      case "NOTE_SAVED":
        items.push({
          eventId: ev.id, category: "note", at: ev.simMinute,
          label: "病历已保存",
          detail: Array.isArray(p.fields) ? `填写 ${p.fields.length} 个栏目` : undefined,
        });
        break;
      case "REPORT_SUBMITTED":
        items.push({
          eventId: ev.id, category: "report", at: ev.simMinute,
          label: `环节报告 · ${typeof p.type === "string" ? p.type : ""}`,
          detail: `评分 ${typeof p.score === "number" ? p.score : "?"} · ${p.pass === true ? "通过" : "待完善"}`,
        });
        break;
      case "EVIDENCE_MARKED": {
        const excerpt = typeof p.excerpt === "string" ? p.excerpt : "";
        items.push({
          eventId: ev.id, category: "marked", at: ev.simMinute,
          label: `学生标记 · ${excerpt.length > 42 ? `${excerpt.slice(0, 42)}…` : excerpt}`,
          detail: "来自对话的学生标记证据",
        });
        break;
      }
    }
  }
  return items;
}

// 导师提示复提策略：按 reasonCode 配置复提窗口（虚拟分钟）与全程最大触发次数。
// 未配置的 reasonCode 走默认策略（15 分钟窗口，不限次数）。
const TUTOR_REPEAT_POLICY: Record<string, { windowMin: number; maxEmits: number }> = {
  shock_without_resuscitation: { windowMin: 30, maxEmits: 3 },
};
const DEFAULT_TUTOR_REPEAT = { windowMin: 15, maxEmits: Number.POSITIVE_INFINITY };

// 动作后管线：推进时间 → 状态迁移 → 导师触发（LLM/模板）→ 安全事件同步
export async function postActionPipeline(
  request: NextRequest,
  s: Session,
  opts: { advanceMin: number; keyAction?: boolean; releaseInfo?: { orderId: string; name: string; result: string; second?: boolean }[]; deteriorated?: boolean },
): Promise<{ snapshot: ReturnType<typeof buildSnapshot>; tutor: TutorIntervention | null }> {
  void opts;
  transitionIfNeeded(s, "action");
  let tutorMsg: TutorIntervention | null = null;
  const trigger = checkTutorTriggers(s);
  // 导师提示复提策略：同一 reasonCode 距上次同级提示满窗口才可复提；
  // “休克未复苏”为持续性安全提醒，复提间隔拉长至 30 虚拟分钟且全程最多 3 次
  // （初次 + 2 次复提），避免休克期间每个动作都弹出相同警告的打扰式体验。
  if (trigger) {
    const policy = TUTOR_REPEAT_POLICY[trigger.reasonCode] ?? DEFAULT_TUTOR_REPEAT;
    const sameReason = s.tutor.filter((t) => t.reasonCode === trigger.reasonCode);
    const lastSame = sameReason[sameReason.length - 1];
    const due = !lastSame || s.simMinute - lastSame.at >= policy.windowMin;
    if (sameReason.length < policy.maxEmits && due) {
      const client = createLLMClient(request);
      const { text, source } = await invokeWithFallback(
        client,
        buildTutorMessages(s, trigger.level, trigger.reasonCode),
        () => fallbackTutor(trigger.level, trigger.reasonCode),
      );
      tutorMsg = {
        id: newId("tutor"), level: trigger.level, triggerType: trigger.triggerType,
        reasonCode: trigger.reasonCode, message: text, at: s.simMinute, stage: s.stage, source,
      };
      s.tutor.push(tutorMsg);
      appendEvent(s, "TUTOR_INTERVENED", { level: trigger.level, reasonCode: trigger.reasonCode, source, stage: s.stage });
    }
  }
  s.lastKeyActionAt = opts.keyAction ? s.simMinute : s.lastKeyActionAt;
  return { snapshot: buildSnapshot(s), tutor: tutorMsg };
}

// 问诊语义抽取：确定性关键词匹配（按病例档案话题；AOSC 用 INQUIRY_TOPICS）
export function extractTopics(text: string, caseId = "case-aosc"): string[] {
  const topics = getSimProfile(caseId)?.inquiryTopics ?? INQUIRY_TOPICS;
  const hits: string[] = [];
  for (const t of topics) {
    if (t.keywords.some((k) => text.includes(k))) hits.push(t.id);
  }
  return hits;
}
