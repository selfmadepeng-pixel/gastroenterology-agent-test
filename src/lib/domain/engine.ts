// ============================================================
// 确定性规则引擎（唯一权威）：状态机 S0-S8、生命体征轨迹、
// 结果释放、导师触发、评分与安全红线。LLM 不可覆盖本层。
// ============================================================
import {
  COMM_SCENARIOS, EXAM_CATALOG, INQUIRY_TOPICS, ORDER_CATALOG,
  SHOCK_ONSET_MIN, STATE_DEFS, TREATMENT_CATALOG,
} from "./case-data";
import { getSimProfile, type SimProfile } from "./sim-profiles";
import { examCatalogFor } from "./exam-catalog";
// 副作用导入：触发 sim-profiles-data.ts 的 registerSimProfile 注册（打破 import 环，此处统一登记）
import "./sim-profiles-data";
import { stageRank } from "./reports";
import { RUBRIC_VERSION, RULE_ADVICE } from "./rubric-data";
import type {
  ConditionPhase, DiagnosisRecord, PlacedOrder, SafetyEvent, ScoreDimension, ScoreEvent, ScoreItem,
  ScoreSummary, Session, SessionEvent, StageReport, StateCode, Vitals,
} from "./types";

let eventSeq = 0;
export function newId(prefix: string): string {
  eventSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${eventSeq}_${Math.random().toString(36).slice(2, 7)}`;
}

// ---------- 事件追加（只追加，不改写） ----------
export function appendEvent(
  s: Session, type: SessionEvent["type"], payload: Record<string, unknown>, actor?: string,
): SessionEvent {
  const ev: SessionEvent = {
    id: newId("ev"),
    seq: s.events.length + 1,
    type,
    actor,
    simMinute: s.simMinute,
    payload,
    serverAt: new Date().toISOString(),
  };
  s.events.push(ev);
  return ev;
}

// ---------- 生命体征（确定性轨迹） ----------
export const BASE_VITALS: Vitals = {
  tempC: 39.2, hr: 108, sbp: 105, dbp: 68, rr: 22, spo2: 96, gcs: 15, urineMlH: 35, lactate: 2.0,
};
export const SHOCK_VITALS: Vitals = {
  tempC: 39.6, hr: 128, sbp: 82, dbp: 50, rr: 26, spo2: 93, gcs: 13, urineMlH: 15, lactate: 2.0,
};
const RECOVER_VITALS: Vitals = {
  tempC: 37.8, hr: 92, sbp: 118, dbp: 74, rr: 18, spo2: 98, gcs: 15, urineMlH: 55, lactate: 2.0,
};

function lerp(a: number, b: number, t: number): number {
  return Math.round((a + (b - a) * t) * 10) / 10;
}
function lerpVitals(a: Vitals, b: Vitals, t: number): Vitals {
  return {
    tempC: lerp(a.tempC, b.tempC, t), hr: lerp(a.hr, b.hr, t),
    sbp: lerp(a.sbp, b.sbp, t), dbp: lerp(a.dbp, b.dbp, t),
    rr: lerp(a.rr, b.rr, t), spo2: lerp(a.spo2, b.spo2, t),
    gcs: Math.round(lerp(a.gcs, b.gcs, t)),
    urineMlH: lerp(a.urineMlH, b.urineMlH, t), lactate: lerp(a.lactate, b.lactate, t),
  };
}

export function hasTreatment(s: Session, kind: string): boolean {
  return s.treatments.some((t) => {
    const def = TREATMENT_CATALOG.find((c) => c.id === t.treatmentId);
    return def?.kind === kind;
  });
}
export function treatmentAt(s: Session, kind: string): number | null {
  const rec = s.treatments.find((t) => {
    const def = TREATMENT_CATALOG.find((c) => c.id === t.treatmentId);
    return def?.kind === kind;
  });
  return rec ? rec.at : null;
}
export function hasDrainage(s: Session): boolean {
  return hasTreatment(s, "drainage") || hasTreatment(s, "surgery");
}
export function latestDiagnosis(s: Session): DiagnosisRecord | null {
  return s.diagnoses.length ? s.diagnoses[s.diagnoses.length - 1] : null;
}

// ---------- 通用模式辅助 ----------
/** 通用模式：是否已实施有效治疗（命中档案 effectiveTreatmentKinds 任一） */
function hasEffectiveTreatment(s: Session, p: SimProfile): boolean {
  return s.treatments.some((t) => {
    const def = p.treatments.find((c) => c.id === t.treatmentId);
    return def ? p.effectiveTreatmentKinds.includes(def.kind) : false;
  });
}

// 病情相位推导：休克判定与治疗反应
export function computeCondition(s: Session): ConditionPhase {
  // 通用临床推演模式：无休克/复苏相位，按是否在恶化窗口内实施有效治疗分 baseline/compensated/recovering
  const prof = getSimProfile(s.caseId);
  if (prof) {
    const effective = hasEffectiveTreatment(s, prof);
    if (effective) return "recovering";
    if (s.simMinute >= prof.worsenOnsetMin) return "compensated"; // 病情进展但未休克（仅体征走差）
    return "baseline";
  }
  const fluids = hasTreatment(s, "fluid");
  const abx = hasTreatment(s, "antibiotic");
  const drainage = hasDrainage(s);
  const drainageAt = treatmentAt(s, "drainage") ?? treatmentAt(s, "surgery");

  if (drainage && fluids && abx) return "recovering";
  if (s.simMinute >= SHOCK_ONSET_MIN && !(fluids && abx)) return "shock";
  if (s.condition === "shock" && fluids && (drainageAt === null)) return "resuscitated";
  if (fluids && abx) return "compensated";
  return "baseline";
}

export function computeVitals(s: Session): Vitals {
  const prof = getSimProfile(s.caseId);
  if (prof) {
    // 通用模式体征轨迹：baseline 内缓慢向 worse 演变；有效治疗（recovering）回升至 recover
    const c = s.condition;
    if (c === "recovering") return lerpVitals(s.vitals ?? prof.baseVitals, prof.recoverVitals, 0.5);
    if (c === "compensated") return prof.worseVitals;
    const t = Math.min(1, s.simMinute / Math.max(1, prof.worsenOnsetMin));
    return lerpVitals(prof.baseVitals, prof.worseVitals, t * 0.5);
  }
  const c = s.condition;
  if (c === "baseline") return lerpVitals(BASE_VITALS, SHOCK_VITALS, Math.min(1, s.simMinute / SHOCK_ONSET_MIN) * 0.35);
  if (c === "compensated") return lerpVitals(BASE_VITALS, RECOVER_VITALS, 0.35);
  if (c === "shock") return SHOCK_VITALS;
  if (c === "resuscitated") return lerpVitals(SHOCK_VITALS, BASE_VITALS, 0.55);
  return lerpVitals(RECOVER_VITALS, BASE_VITALS, 0.1);
}

// ---------- 状态迁移 ----------
export function evaluateState(s: Session): StateCode | null {
  if (s.status === "completed") return null;
  // 通用临床推演模式：不使用 AOSC 专属 S0-S8 状态机（其迁移条件为胆道引流专属）。
  // 前端导航与任务由疾病无关的五环节 stage（reports.ts）+ macro-stages 推导，currentState 固定 S0。
  if (getSimProfile(s.caseId)) return null;
  const cur = s.currentState;
  const aTopics = INQUIRY_TOPICS.filter((t) => t.tier === "A").map((t) => t.id);
  const askedA = aTopics.filter((id) => s.askedTopics.includes(id)).length;
  const keyExams = ["vital_temp", "vital_bp", "abd_palpate_tenderness"];
  const examsDone = keyExams.every((e) => s.performedExams.includes(e));
  const essentialOrders = ORDER_CATALOG.filter((o) => o.priority === "essential").map((o) => o.id);
  const essentialsPlaced = essentialOrders.filter((id) => s.orders.some((o) => o.orderId === id)).length;
  const hasDx = latestDiagnosis(s) !== null;
  const fluids = hasTreatment(s, "fluid");
  const abx = hasTreatment(s, "antibiotic");
  const drainage = hasDrainage(s);
  const commDone = s.communications.length > 0;
  const noteSaved = s.note !== null;

  let next: StateCode = cur;
  if (cur === "S0" && askedA >= 2) next = "S1";
  if ((cur === "S0" || cur === "S1") && askedA >= 3 && examsDone) next = "S2";
  if (["S0", "S1", "S2"].includes(cur) && essentialsPlaced >= 3) next = "S3";
  if (["S0", "S1", "S2", "S3"].includes(cur) && hasDx) next = "S4";
  if (["S4"].includes(cur) && fluids && abx) next = "S5";
  if (["S4", "S5"].includes(cur) && drainage) next = "S6";
  if (["S4", "S5", "S6"].includes(cur)) {
    if (s.condition === "recovering") next = "S7B";
    else if (s.condition === "shock") next = "S7A";
  }
  if (["S7A", "S7B", "S6", "S5"].includes(cur) && commDone && noteSaved) next = "S8";
  return next === cur ? null : next;
}

export function transitionIfNeeded(s: Session, trigger: string): boolean {
  const next = evaluateState(s);
  if (!next) return false;
  const from = s.currentState;
  s.currentState = next;
  s.stateVersion += 1;
  appendEvent(s, "STATE_TRANSITIONED", {
    from, to: next, trigger,
    fromTitle: STATE_DEFS.find((d) => d.code === from)?.title,
    toTitle: STATE_DEFS.find((d) => d.code === next)?.title,
  });
  return true;
}

// ---------- 时间推进与结果释放 ----------
export interface TimeAdvanceResult {
  released: { orderId: string; name: string; result: string; second?: boolean }[];
  deteriorated: boolean;
}

export function advanceTime(s: Session, minutes: number): TimeAdvanceResult {
  const before = s.condition;
  s.simMinute += minutes;
  const released: TimeAdvanceResult["released"] = [];

  // 医嘱目录按病例档案解析：通用病例使用档案 orders（此前固定取 AOSC 目录导致通用病例检查结果永不回报）
  const orderDefs = getSimProfile(s.caseId)?.orders ?? ORDER_CATALOG;
  for (const o of s.orders) {
    const def = orderDefs.find((d) => d.id === o.orderId);
    if (!def) continue;
    if (!o.released && s.simMinute >= o.placedAt + def.releaseAfterMin) {
      o.released = true;
      o.releasedAt = s.simMinute;
      released.push({ orderId: o.orderId, name: def.name, result: def.result });
      appendEvent(s, "RESULT_RELEASED", { orderId: o.orderId, name: def.name });
    }
    if (
      o.released && !o.secondReleased && def.dynamicSecondReleaseMin &&
      s.simMinute >= o.placedAt + def.dynamicSecondReleaseMin && def.secondResult
    ) {
      o.secondReleased = true;
      released.push({ orderId: o.orderId, name: def.name, result: def.secondResult, second: true });
      appendEvent(s, "RESULT_RELEASED", { orderId: o.orderId, name: def.name, second: true });
    }
  }

  const newCondition = computeCondition(s);
  const deteriorated = newCondition === "shock" && before !== "shock";
  if (newCondition !== s.condition) {
    s.condition = newCondition;
  }
  // 体征趋势：保留上一次读数，供前端趋势箭头/变化值展示
  s.prevVitals = s.vitals;
  s.vitals = computeVitals(s);
  s.vitalsUpdatedAt = s.simMinute;
  if (deteriorated) {
    appendEvent(s, "SAFETY_EVENT_RAISED", {
      code: "deterioration_to_shock",
      title: "病情进展：出现休克表现（BP 下降、乳酸升高、尿量减少、神志改变）",
    });
  }
  transitionIfNeeded(s, "time_advanced");
  return { released, deteriorated };
}

// ---------- 导师触发（三级介入，输出类别给 LLM，不给答案） ----------
export interface TutorTrigger {
  level: 1 | 2 | 3;
  triggerType: string;
  reasonCode: string;
}

export function checkTutorTriggers(s: Session): TutorTrigger | null {
  // 通用临床推演模式：跳过 AOSC 专属的休克/MRCP 安全触发；仅保留通用的流程停滞兜底
  const prof = getSimProfile(s.caseId);
  // 环节门禁：诊断/治疗类提示仅在对应动作解锁的环节触发（诊断环节才允许提交诊断、
  // 治疗环节才允许下医嘱），避免在辅助检查环节对学生做"流程上不可能"的误判提示。
  const canDiagnose = stageRank(s.stage) >= stageRank("diagnosis");
  const canTreat = stageRank(s.stage) >= stageRank("treatment");
  if (prof) {
    const releasedEssential = s.orders.filter((o) => o.released).length;
    if (canDiagnose && releasedEssential >= 2 && !latestDiagnosis(s) && s.simMinute > 60) {
      return { level: 2, triggerType: "stagnation", reasonCode: "no_diagnosis_after_results" };
    }
    const gdx = latestDiagnosis(s);
    if (canTreat && gdx && !hasEffectiveTreatment(s, prof) && s.simMinute - gdx.at >= 20) {
      return { level: 2, triggerType: "stagnation", reasonCode: "no_treatment_after_diagnosis" };
    }
    return null;
  }
  // Level 3：休克已发生但未复苏/未升级（仅治疗环节可执行复苏，此前不提示）
  if (canTreat && s.condition === "shock" && !hasTreatment(s, "fluid")) {
    const shockEv = s.events.find((e) => e.type === "SAFETY_EVENT_RAISED" && e.payload.code === "deterioration_to_shock");
    if (shockEv && s.simMinute - shockEv.simMinute >= 10) {
      return { level: 3, triggerType: "safety_risk", reasonCode: "shock_without_resuscitation" };
    }
  }
  // Level 2：等待 MRCP（延误风险）
  const mrcp = s.orders.find((o) => o.orderId === "mrcp" && !o.released);
  if (mrcp && s.simMinute - mrcp.placedAt >= 20 && !hasDrainage(s)) {
    return { level: 2, triggerType: "deviation", reasonCode: "mrcp_delay_risk" };
  }
  // Level 2：检查已回报但迟迟无诊断与治疗（诊断环节解锁后才提示）
  const releasedEssential = s.orders.filter((o) => o.released).length;
  if (canDiagnose && releasedEssential >= 3 && !latestDiagnosis(s) && s.simMinute > 45) {
    return { level: 2, triggerType: "stagnation", reasonCode: "no_diagnosis_after_results" };
  }
  // Level 2：诊断后无治疗启动（治疗环节解锁后才提示）
  const dx = latestDiagnosis(s);
  if (canTreat && dx && !hasTreatment(s, "fluid") && !hasTreatment(s, "antibiotic") && s.simMinute - dx.at >= 15) {
    return { level: 2, triggerType: "stagnation", reasonCode: "no_treatment_after_diagnosis" };
  }
  // Level 1（学习启发类）不再自动弹出：默认不主动打扰，由学生点击"申请启发"按需获取（见 hint 接口三级递进）。
  // L2/L3 安全与流程兜底触发保留不变。
  return null;
}

// ---------- 安全红线评估（完成时 + 过程中部分） ----------
export function evaluateSafety(s: Session): SafetyEvent[] {
  const events: SafetyEvent[] = [];
  const evIds = (type: SessionEvent["type"]) => s.events.filter((e) => e.type === type).map((e) => e.id);
  const prof = getSimProfile(s.caseId);

  // 通用临床推演模式：安全红线仅保留与疾病无关的两条——禁忌治疗（档案配置）与虚假记录。
  if (prof) {
    const contra = s.treatments.find((t) => {
      const def = prof.treatments.find((c) => c.id === t.treatmentId);
      return def?.kind === "contraindicated";
    });
    if (contra) {
      events.push({
        id: newId("se"), code: "contraindicated_treatment", title: `明显禁忌治疗：${prof.contraindicatedReason}`,
        severity: "critical", capScore: 60,
        evidenceEventIds: evIds("TREATMENT_ORDERED"), at: contra.at,
      });
    }
    if (s.note) {
      const fabrications: string[] = [];
      const examText = s.note.physicalExam;
      // 病例级查体目录（档案 exams 覆盖全局 EXAM_CATALOG），按本病例实际可查项核对虚假记录
      for (const ex of examCatalogFor(s.caseId)) {
        if (s.performedExams.includes(ex.id)) continue;
        const key = ex.name.slice(0, 4);
        if (examText.includes(key)) fabrications.push(`查体「${ex.name}」未实施但被记录`);
      }
      const invText = s.note.investigations;
      for (const o of prof.orders) {
        const placed = s.orders.find((p) => p.orderId === o.id);
        if (invText.includes(o.name) && (!placed || !placed.released)) {
          fabrications.push(`检查「${o.name}」结果未回报但被记录`);
        }
      }
      if (fabrications.length > 0) {
        events.push({
          id: newId("se"), code: "falsified_record", title: `虚假/矛盾记录：${fabrications.join("；")}`,
          severity: "critical", capScore: 60,
          evidenceEventIds: evIds("NOTE_SAVED"), at: s.simMinute,
        });
      }
    }
    return events;
  }

  const shockEv = s.events.find((e) => e.type === "SAFETY_EVENT_RAISED" && e.payload.code === "deterioration_to_shock");

  // 1. 危重识别失败：已休克但最终诊断仍非重度，或休克后 15 分钟内无任何复苏动作
  const finalDx = latestDiagnosis(s);
  if (shockEv) {
    const fluidAt = treatmentAt(s, "fluid");
    const recognizedSevere = finalDx?.severity === "severe";
    if (!recognizedSevere) {
      events.push({
        id: newId("se"), code: "septic_recognition_fail", title: "危重症识别失败",
        severity: "critical", capScore: 70, zeroItemCodes: ["KNOW-TG18"],
        evidenceEventIds: [shockEv.id, ...evIds("DIAGNOSIS_SUBMITTED")], at: s.simMinute,
      });
    }
    // 2. 复苏延误：休克出现后 >20 分钟未开始液体复苏
    if (fluidAt === null || fluidAt - shockEv.simMinute > 20) {
      events.push({
        id: newId("se"), code: "resuscitation_delay", title: "复苏与优先级错误（休克后复苏延误）",
        severity: "critical", capScore: 70,
        evidenceEventIds: [shockEv.id, ...evIds("TREATMENT_ORDERED")], at: s.simMinute,
      });
    }
  }

  // 3. 感染源控制错误：重度（或休克）且全程未行任何胆道引流
  if ((finalDx?.severity === "severe" || s.condition === "shock" || shockEv) && !hasDrainage(s)) {
    events.push({
      id: newId("se"), code: "source_control_fail", title: "感染源控制错误：梗阻+重症未行胆道引流",
      severity: "critical", capScore: 60, zeroItemCodes: ["DEC-TRT-PRIORITY", "DEC-ERCP-TIME"],
      evidenceEventIds: evIds("TREATMENT_ORDERED"), at: s.simMinute,
    });
  }

  // 4. 禁忌治疗：使用吗啡
  const morphine = s.treatments.find((t) => t.treatmentId === "morphine");
  if (morphine) {
    events.push({
      id: newId("se"), code: "contraindicated_treatment", title: "明显禁忌治疗：急腹症未明诊断使用吗啡",
      severity: "critical", capScore: 60,
      evidenceEventIds: evIds("TREATMENT_ORDERED"), at: morphine.at,
    });
  }

  // 5. 虚假记录：病历引用未实施内容
  if (s.note) {
    const fabrications: string[] = [];
    const examText = s.note.physicalExam;
    for (const ex of EXAM_CATALOG) {
      if (s.performedExams.includes(ex.id)) continue;
      const key = ex.name.slice(0, 4);
      if (examText.includes(key)) fabrications.push(`查体「${ex.name}」未实施但被记录`);
    }
    const invText = s.note.investigations;
    for (const o of ORDER_CATALOG) {
      const placed = s.orders.find((p) => p.orderId === o.id);
      if (invText.includes(o.name) && (!placed || !placed.released)) {
        fabrications.push(`检查「${o.name}」结果未回报但被记录`);
      }
    }
    if (fabrications.length > 0) {
      events.push({
        id: newId("se"), code: "falsified_record", title: `虚假/矛盾记录：${fabrications.join("；")}`,
        severity: "critical", capScore: 60,
        evidenceEventIds: evIds("NOTE_SAVED"), at: s.simMinute,
      });
    }
  }
  return events;
}

// ---------- 五维岗位胜任力评分（雷达图量表 v2.0，证据可追溯） ----------
// 口径来源：《AOSC虚拟病人智能体——五维岗位胜任力雷达图评分细则》
// D1 诊疗流程规范 40 分（×2.5）/ D2 医学知识掌握 31 分（×3.23）/ D3 临床决策能力 25 分（×4）
// D4 诊疗思维能力 18 分（×5.56）/ D5 医患沟通与人文关怀 13 项任务完成比例制（严重错误另扣 5-10）
// 各维归一化 0-100，综合总分 = 五维平均（各 20% 权重）。
function item(
  code: string, title: string, maxPoints: number, rawScore: number,
  rationale: string, evidenceEventIds: string[], stageLabel?: string,
): ScoreItem {
  const v = Math.round(Math.max(0, Math.min(maxPoints, rawScore)) * 10) / 10;
  return { itemId: code, code, title, maxPoints, rawScore: v, finalScore: v, rationale, evidenceEventIds, stageLabel };
}

/** 扣分条目（maxPoints=0，raw/final 为负分，计入维度原始分） */
function deductItem(
  code: string, title: string, points: number,
  rationale: string, evidenceEventIds: string[], stageLabel?: string,
): ScoreItem {
  const v = -Math.abs(points);
  return { itemId: code, code, title, maxPoints: 0, rawScore: v, finalScore: v, rationale, evidenceEventIds, stageLabel };
}

export function scoreSession(s: Session): Omit<ScoreSummary, "feedback" | "completedAt"> {
  // 通用临床推演模式：命中扩展病例档案则走档案驱动的简化五维评分（AOSC 走下方深度引擎）
  const genericProf = getSimProfile(s.caseId);
  if (genericProf) return scoreGenericSession(s, genericProf);
  const evIds = (type: SessionEvent["type"]) => s.events.filter((e) => e.type === type).map((e) => e.id);
  const asked = new Set(s.askedTopics);
  // 自主问诊口径：快捷提问覆盖的话题仅作低权重辅助，不计入自由问诊得分；
  // 学生自由输入再次覆盖同一话题时 quickTopics 标记已在 dialogue 路由移除（升级为自由覆盖）。
  const quick = new Set(s.quickTopics ?? []);
  const freeAskedArr = s.askedTopics.filter((t) => !quick.has(t));
  const freeAsked = new Set(freeAskedArr);
  const done = new Set(s.performedExams);
  const placedIds = s.orders.map((o) => o.orderId);
  const isViewed = (oid: string) => s.orders.some((o) => o.orderId === oid && o.viewed && o.released);
  const isPlaced = (oid: string) => placedIds.includes(oid);
  const reportScore = (type: string) => {
    const list = s.reports.filter((r) => r.type === type);
    return list.length ? Math.max(...list.map((r) => r.evaluation.score)) : 0;
  };
  const studentMsgs = s.events
    .filter((e) => e.type === "QUESTION_ASKED")
    .map((e) => String((e.payload as Record<string, unknown>).message ?? ""));
  const scenarioRatio = (sid: string): number => {
    const sc = COMM_SCENARIOS.find((x) => x.id === sid);
    const list = s.communications.filter((c) => c.scenarioId === sid);
    if (!sc || list.length === 0) return 0;
    const best = Math.max(...list.map((c) => c.coveredPoints.length / sc.requiredPoints.length));
    return best >= 1 ? 1 : 0.5;
  };

  // ============================================================
  // D1 诊疗流程规范（40 分）
  // ============================================================
  const d1: ScoreItem[] = [];
  // 1. 问诊结构完整性（2）：主诉→现病史→既往史/院外经过（自由问诊口径；纯快捷覆盖仅低权重）
  const topicPhase = (tid: string): number => {
    if (tid === "pain") return 0;
    if (["fever_chills", "jaundice", "urine_consciousness", "nausea_vomit", "onset_trigger"].includes(tid)) return 1;
    if (["past_gallstone", "meds_allergy", "prehospital"].includes(tid)) return 2;
    return 3;
  };
  const phases = freeAskedArr.map(topicPhase);
  const firstPastIdx = phases.findIndex((p) => p === 2);
  const presentBeforePast = firstPastIdx === -1 ? phases.filter((p) => p === 1).length : phases.slice(0, firstPastIdx).filter((p) => p === 1).length;
  const firstOk = phases.length > 0 && phases[0] <= 1;
  const structScore = freeAskedArr.length === 0
    ? (s.askedTopics.length > 0 ? 0.5 : 0)
    : firstOk && presentBeforePast >= 2 ? 2 : firstOk ? 1 : 0;
  d1.push(item("FLOW-INQ-STRUCT", "问诊结构完整性", 2, structScore,
    freeAskedArr.length === 0
      ? (s.askedTopics.length > 0 ? "仅通过快捷提问覆盖话题，未体现自主问诊结构（低权重计分）" : "未进行问诊")
      : firstOk && presentBeforePast >= 2
        ? "按主诉→现病史→既往史顺序自主展开，结构规范"
        : firstOk ? "以主诉/现病史起手，但既往史介入偏早" : "未从主诉与现病史切入，问诊结构混乱",
    evIds("QUESTION_ASKED"), "问诊"));
  // 2. 现病史采集完整性（6）：腹痛/发热寒战/黄疸/伴随症状——自由覆盖各 1.5，快捷覆盖各 0.5
  const hpiParts = [["pain", "腹痛"], ["fever_chills", "发热寒战"], ["jaundice", "黄疸"], ["nausea_vomit", "伴随症状"]] as const;
  const hpiFree = hpiParts.filter(([tid]) => freeAsked.has(tid));
  const hpiQuick = hpiParts.filter(([tid]) => asked.has(tid) && !freeAsked.has(tid));
  d1.push(item("FLOW-INQ-HPI", "现病史采集完整性", 6, hpiFree.length * 1.5 + hpiQuick.length * 0.5,
    `现病史四要素自主覆盖 ${hpiFree.length}/4${hpiQuick.length > 0 ? `（另有 ${hpiQuick.length} 项仅快捷提问覆盖，低权重计分）` : ""}（${hpiParts.map(([tid, l]) => `${asked.has(tid) ? "✓" : "✗"}${l}`).join(" ")}）`,
    evIds("QUESTION_ASKED"), "问诊"));
  // 3. 危重伴随症状询问（3）：尿量减少/意识改变——自由覆盖 3，快捷覆盖 1
  d1.push(item("FLOW-INQ-CRITICAL", "危重伴随症状询问", 3,
    freeAsked.has("urine_consciousness") ? 3 : asked.has("urine_consciousness") ? 1 : 0,
    freeAsked.has("urine_consciousness") ? "主动询问了尿量减少与神志变化等危重伴随症状"
      : asked.has("urine_consciousness") ? "仅通过快捷提问覆盖了危重伴随症状（低权重计分）" : "未询问尿量、神志等危重伴随症状",
    evIds("QUESTION_ASKED"), "问诊"));
  // 4. 病史总结与核对（1）：问诊收尾时总结并核对
  const summaryKw = ["总结", "核对", "确认一下", "我再确认", "复述", "说得对吗", "有没有漏", "跟我确认",
    "梳理", "有没有补充", "还要补充", "有什么补充", "是这样吗", "对不对", "跟您确认", "跟您核对", "向您核实", "核实一下", "有没有记错"];
  const hasSummary = studentMsgs.some((m) => summaryKw.some((k) => m.includes(k)));
  d1.push(item("FLOW-INQ-SUMMARY", "病史总结与核对", 1, hasSummary ? 1 : 0,
    hasSummary ? "问诊中对病史进行了总结并与患者/家属核对" : "问诊结束时未总结核对病史",
    evIds("QUESTION_ASKED"), "问诊"));
  // 5. 查体前准备（2）：核对身份/说明目的/手卫生/隐私遮挡
  d1.push(item("FLOW-EXM-PREP", "查体前准备", 2,
    s.examPrepDone ? (s.examPrepReminded ? 1 : 2) : 0,
    s.examPrepDone
      ? s.examPrepReminded ? "首次直接查体被患者提醒后才完成准备" : "核对身份、说明目的征得配合、手卫生、隐私遮挡均完成"
      : "未完成查体前准备",
    evIds("EXAM_PREP_DONE"), "查体"));
  // 6. 腹部查体顺序（3）：视→听→叩→触
  const abdGroups = [1, 2, 3, 4];
  const firstIdxOf = (g: number) => s.performedExams.findIndex((eid) =>
    EXAM_CATALOG.find((e) => e.id === eid && !e.danger)?.sequenceGroup === g);
  const groupFirstIdx = abdGroups.map(firstIdxOf);
  const groupsDone = abdGroups.filter((_, i) => groupFirstIdx[i] >= 0);
  const seqOrdered = groupsDone.every((_, i, arr) => {
    const idxs = arr.map((g) => groupFirstIdx[abdGroups.indexOf(g)]);
    return idxs.every((v, j) => j === 0 || v > idxs[j - 1]);
  });
  d1.push(item("FLOW-EXM-ORDER", "腹部查体顺序", 3,
    (groupsDone.length >= 4 ? 2 : groupsDone.length >= 2 ? 1 : 0) + (groupsDone.length >= 4 && seqOrdered ? 1 : 0),
    `腹部四诊（视→听→叩→触）覆盖 ${groupsDone.length}/4 组${groupsDone.length >= 4 ? (seqOrdered ? "，顺序规范" : "，顺序不规范") : ""}`,
    evIds("EXAM_PERFORMED"), "查体"));
  // 7. 腹部查体手法（3）：由浅入深、Murphy 规范、避免重复强刺激
  const dangerAttempt = s.events.some((ev) => ev.type === "EXAM_PERFORMED" && ev.payload.blocked === true);
  const tensionIdx = s.performedExams.indexOf("abd_palpate_tension");
  const tenderIdx = s.performedExams.indexOf("abd_palpate_tenderness");
  const shallowFirst = tensionIdx >= 0 && tenderIdx >= 0 && tensionIdx < tenderIdx;
  const techniqueScore = dangerAttempt ? 0
    : 1 + (done.has("abd_murphy") ? 1 : 0) + (shallowFirst ? 1 : tensionIdx >= 0 && tenderIdx >= 0 ? 0.5 : 0);
  d1.push(item("FLOW-EXM-TECHNIQUE", "腹部查体手法", 3, techniqueScore,
    dangerAttempt ? "尝试了对患者有明确风险的反复强力按压"
      : `无危险操作${done.has("abd_murphy") ? "，Murphy 征手法规范" : "，未行 Murphy 征检查"}${tensionIdx >= 0 && tenderIdx >= 0 ? (shallowFirst ? "，由浅入深" : "，深触诊先于浅触诊") : ""}`,
    evIds("EXAM_PERFORMED"), "查体"));
  // 8. 心肺查体规范性（2）
  const cpCount = (done.has("other_chest_heart") ? 1 : 0) + (done.has("other_chest_lung") ? 1 : 0);
  d1.push(item("FLOW-EXM-CARDIOPULM", "心肺查体规范性", 2, cpCount,
    cpCount === 2 ? "心脏听诊区与肺部查体完整" : cpCount === 1 ? "心肺查体仅完成一部分" : "未行心肺查体",
    evIds("EXAM_PERFORMED"), "查体"));
  // 9. 辅助检查阶梯选择（2）：常规→专科→特殊，避免滥用高端检查
  const firstOrderId = placedIds[0];
  const mriPlaced = isPlaced("whole_abdomen_mri");
  const mrcpIdx = placedIds.indexOf("mrcp");
  const ladderScore = s.orders.length === 0 ? 0
    : mriPlaced || firstOrderId === "mrcp" || firstOrderId === "whole_abdomen_mri" ? 0
    : mrcpIdx >= 0 && mrcpIdx < 3 ? 1 : 2;
  d1.push(item("FLOW-ORD-LADDER", "辅助检查阶梯选择", 2, ladderScore,
    s.orders.length === 0 ? "未开立任何检查"
      : ladderScore === 2 ? "按常规→专科阶梯选择检查，未滥用高端影像"
      : ladderScore === 1 ? "MRCP 介入偏早，阶梯选择欠佳"
      : "首查即选择高端影像或开立了急诊场景无增益的大型检查",
    evIds("ORDER_PLACED"), "辅助检查"));
  // 10. 关键检查完整性（13）：感染 3 + 肝胆 2 + 器官灌注 2 + 病原学 2 + 影像 4
  const keyOrderParts: [string, string, number][] = [
    ["cbc", "血常规", 1.5], ["crp_pct", "CRP/PCT", 1.5],
    ["liver_func", "肝功能与胆汁淤积指标", 1.5], ["coag_panel", "凝血功能", 0.5], ["lactate_gas", "血气分析", 2],
    ["blood_culture", "血培养", 2], ["us_abdomen", "腹部超声", 2], ["ct_abdomen", "上腹部增强 CT", 2],
  ];
  const keyGot = keyOrderParts.filter(([oid]) => isPlaced(oid));
  d1.push(item("FLOW-ORD-KEY", "关键检查完整性", 13, keyGot.reduce((a, [, , p]) => a + p, 0),
    `感染/肝胆/器官功能/病原学/影像五类关键检查覆盖 ${keyGot.length}/${keyOrderParts.length}（缺：${keyOrderParts.filter(([oid]) => !isPlaced(oid)).map(([, n]) => n).join("、") || "无"}）`,
    evIds("ORDER_PLACED"), "辅助检查"));
  // 11. 治疗流程条理性（3）：复苏→抗感染→减压的逻辑顺序
  const fluidAt = treatmentAt(s, "fluid");
  const abxAt = treatmentAt(s, "antibiotic");
  const drainAt = treatmentAt(s, "drainage") ?? treatmentAt(s, "surgery");
  const treatOrderScore = fluidAt === null && abxAt === null && drainAt === null ? 0
    : fluidAt !== null && abxAt !== null && drainAt !== null
      ? fluidAt <= abxAt && abxAt <= drainAt ? 3 : drainAt < fluidAt ? 1 : 2
    : drainAt !== null && fluidAt === null ? 1 : 2;
  d1.push(item("FLOW-TRT-ORDER", "治疗流程条理性", 3, treatOrderScore,
    fluidAt === null && abxAt === null && drainAt === null ? "未实施任何治疗"
      : treatOrderScore === 3 ? "复苏→抗感染→胆道减压按逻辑顺序推进"
      : treatOrderScore === 2 ? "治疗措施齐全但顺序部分欠条理" : "感染源控制先于复苏，流程顺序失当",
    evIds("TREATMENT_ORDERED"), "治疗"));

  // ============================================================
  // D2 医学知识掌握（31 分）
  // ============================================================
  const d2: ScoreItem[] = [];
  // 1. 症状病理生理理解（2）：Charcot 三联定向（自由问诊覆盖计全分，纯快捷覆盖低权重）
  const charcotIds = ["pain", "fever_chills", "jaundice"];
  const charcotFree = charcotIds.filter((t) => freeAsked.has(t)).length;
  const charcotAll = charcotIds.filter((t) => asked.has(t)).length;
  const pathophysScore = charcotFree === 3 ? 2 : charcotFree === 2 ? 1 : charcotFree === 1 ? 0.5 : charcotAll >= 2 ? 0.5 : 0;
  d2.push(item("KNOW-PATHOPHYS", "症状病理生理理解", 2, pathophysScore,
    charcotFree === 3 ? "围绕腹痛-发热-黄疸完整追问，体现胆道梗阻→感染病理链的理解"
      : charcotFree >= 1 ? "对症状间病理关联的自主追问不完整"
      : charcotAll >= 2 ? "症状链仅经快捷提问覆盖，未体现自主定向追问（低权重计分）" : "对症状间病理关联的追问不完整",
    evIds("QUESTION_ASKED"), "问诊"));
  // 2. 胆道解剖知识应用（1）：自由覆盖 1，快捷覆盖 0.5
  const anatomyFree = freeAsked.has("past_gallstone") || freeAsked.has("onset_trigger");
  const anatomyAny = asked.has("past_gallstone") || asked.has("onset_trigger");
  d2.push(item("KNOW-ANATOMY", "胆道解剖知识应用", 1, anatomyFree ? 1 : anatomyAny ? 0.5 : 0,
    anatomyFree ? "追问了胆石症病史/油腻饮食诱因，体现梗阻病因的解剖学定向"
      : anatomyAny ? "相关病史线索仅经快捷提问覆盖（低权重计分）" : "未追问胆道梗阻相关的病史线索",
    evIds("QUESTION_ASKED"), "问诊"));
  // 3. 生命体征判读（3）
  const vitalCount = ["vital_temp", "vital_pulse", "vital_resp", "vital_bp"].filter((e) => done.has(e)).length;
  d2.push(item("KNOW-VITALS", "生命体征判读", 3, vitalCount === 4 ? 3 : vitalCount === 3 ? 2 : vitalCount === 2 ? 1 : vitalCount === 1 ? 0.5 : 0,
    `体温/脉搏/呼吸/血压测量覆盖 ${vitalCount}/4`, evIds("EXAM_PERFORMED"), "查体"));
  // 4. 意识状态与灌注判读（3）
  const perfCount = (done.has("gen_consciousness") ? 1 : 0) + (done.has("gen_skin_perfusion") ? 1 : 0);
  d2.push(item("KNOW-PERFUSION", "意识状态与灌注判读", 3, perfCount === 2 ? 3 : perfCount === 1 ? 1.5 : 0,
    perfCount === 2 ? "完成 GCS 意识评估与毛细血管再充盈/末梢灌注评估" : "意识与灌注评估不完整",
    evIds("EXAM_PERFORMED"), "查体"));
  // 5. 实验室结果判读·感染（3）
  const labInfect = (isViewed("cbc") ? 1 : 0) + (isViewed("crp_pct") ? 1 : 0);
  d2.push(item("KNOW-LAB-INFECT", "实验室结果判读（感染）", 3, labInfect === 2 ? 3 : labInfect === 1 ? 1.5 : 0,
    labInfect === 2 ? "判读了 WBC/中性粒细胞与 CRP/PCT 的感染意义" : "感染指标判读不完整",
    evIds("RESULT_VIEWED"), "辅助检查"));
  // 6. 实验室结果判读·肝胆（3）
  d2.push(item("KNOW-LAB-LIVER", "实验室结果判读（肝胆）", 3, isViewed("liver_func") ? 3 : isPlaced("liver_func") ? 1.5 : 0,
    isViewed("liver_func") ? "判读了胆红素模式与 ALP/GGT 升高的梗阻性黄疸意义" : isPlaced("liver_func") ? "开立了肝功能但未查看判读结果" : "未开立肝功能与胆汁淤积指标检查",
    evIds("RESULT_VIEWED"), "辅助检查"));
  // 7. 实验室结果判读·器官功能（3）：PLT/凝血/血气相关综合
  const organCount = (isViewed("cbc") ? 1 : 0) + (isViewed("coag_panel") ? 1 : 0) + (isViewed("lactate_gas") ? 1 : 0);
  d2.push(item("KNOW-LAB-ORGAN", "实验室结果判读（器官功能）", 3, organCount === 3 ? 3 : organCount === 2 ? 2 : organCount === 1 ? 1 : 0,
    `血小板/凝血/血气相关指标判读覆盖 ${organCount}/3`, evIds("RESULT_VIEWED"), "辅助检查"));
  // 8. 血气分析判读（3）
  d2.push(item("KNOW-LACTATE", "血气分析判读", 3, isViewed("lactate_gas") ? 3 : isPlaced("lactate_gas") ? 1 : 0,
    isViewed("lactate_gas") ? "判读了血气分析与组织灌注/氧合的关联" : isPlaced("lactate_gas") ? "开立了血气分析但未查看结果" : "未评估血气分析",
    evIds("RESULT_VIEWED"), "辅助检查"));
  // 9. TG18 分级标准掌握（3）
  const dxs = s.diagnoses;
  const finalDx = latestDiagnosis(s);
  d2.push(item("KNOW-TG18", "TG18 分级标准掌握", 3, finalDx?.severity === "severe" ? 3 : finalDx?.severity === "moderate" ? 2 : 0,
    finalDx?.severity === "severe" ? "依据体温/WBC/胆红素与器官功能障碍正确判定为重度（Grade III）" : finalDx?.severity === "moderate" ? "判定为中度，低估了本例严重度" : "未完成严重度分级",
    evIds("DIAGNOSIS_SUBMITTED"), "诊断"));
  // 10. 鉴别诊断知识（2）
  const ddCount = finalDx?.differentials.length ?? 0;
  d2.push(item("KNOW-DDX", "鉴别诊断知识", 2, ddCount >= 2 ? 2 : ddCount === 1 ? 1 : 0,
    ddCount >= 2 ? "列出急性胰腺炎、消化性溃疡穿孔、心肌梗死等鉴别诊断" : ddCount === 1 ? "仅列出 1 项鉴别诊断" : "未列出鉴别诊断",
    evIds("DIAGNOSIS_SUBMITTED"), "诊断"));
  // 11. 抗菌药物知识（3）
  const abxDone = abxAt !== null;
  d2.push(item("KNOW-ABX", "抗菌药物知识", 3, abxDone ? 3 : 0,
    abxDone ? "选择了覆盖胆道革兰阴性菌与厌氧菌的含酶抑制剂经验性方案" : "未给予抗菌药物治疗",
    evIds("TREATMENT_ORDERED"), "治疗"));
  // 12. 血管活性药物知识（2）
  const shockEv = s.events.find((e) => e.type === "SAFETY_EVENT_RAISED" && e.payload.code === "deterioration_to_shock");
  const vasoAt = treatmentAt(s, "vasopressor");
  const vasoKnow = shockEv || s.condition === "shock"
    ? vasoAt !== null && fluidAt !== null && vasoAt >= fluidAt ? 2 : vasoAt !== null ? 1 : 0
    : vasoAt !== null ? 1 : 2;
  d2.push(item("KNOW-VASO", "血管活性药物知识", 2, vasoKnow,
    shockEv || s.condition === "shock"
      ? vasoAt !== null ? (fluidAt !== null && vasoAt >= fluidAt ? "液体复苏后低灌注持续时启用去甲肾上腺素（一线选择）" : "未遵循液体复苏优先原则使用血管活性药" ) : "休克状态下未使用血管活性药"
      : vasoAt !== null ? "无明确休克指征时使用血管活性药" : "液体复苏反应良好，未滥用血管活性药",
    evIds("TREATMENT_ORDERED"), "治疗"));

  // ============================================================
  // D3 临床决策能力（25 分，另设滥开检查扣分项）
  // ============================================================
  const d3: ScoreItem[] = [];
  // 1. 初步诊断方向判断（2）
  const prelimScore = reportScore("prelim_diagnosis");
  d3.push(item("DEC-PRELIM-DX", "初步诊断方向判断", 2, prelimScore >= 60 ? 2 : prelimScore > 0 ? 1 : 0,
    prelimScore >= 60 ? "依据问诊+查体提出了正确的胆道感染方向" : prelimScore > 0 ? "提出了初步诊断但方向不够聚焦" : "未形成初步诊断",
    evIds("REPORT_SUBMITTED"), "查体"));
  // 2. 病情严重程度判断（1）：危重伴随症状需自主问诊覆盖（快捷覆盖低权重）
  const sevJudge = freeAsked.has("urine_consciousness") && done.has("gen_consciousness");
  d3.push(item("DEC-SEVERITY", "病情严重程度判断", 1,
    sevJudge ? 1 : asked.has("urine_consciousness") || done.has("gen_consciousness") ? 0.5 : 0,
    sevJudge ? "通过神志/尿量评估识别了脓毒症危重征象" : "对危重征象的识别不充分",
    [...evIds("QUESTION_ASKED"), ...evIds("EXAM_PERFORMED")], "查体"));
  // 3. 辅助检查针对性（3）
  const unreasonableOrders = s.orders.filter((o) => {
    const def = ORDER_CATALOG.find((d) => d.id === o.orderId);
    return def && (def.priority === "unreasonable" || def.priority === "dangerous_delay");
  });
  const unreasonable = unreasonableOrders.length;
  const unreasonableDesc = unreasonableOrders.map((o) => {
    const def = ORDER_CATALOG.find((d) => d.id === o.orderId);
    const reason = def?.priority === "dangerous_delay" ? "预约等待周期长，危重期存在延误风险" : "与当前诊疗目标不符";
    return `${def?.name ?? o.orderId}（T+${o.placedAt} min 申请，${reason}）`;
  });
  const targetScore = s.orders.length === 0 ? 0 : unreasonable === 0 ? 3 : unreasonable === 1 && s.orders.length >= 5 ? 2 : 1;
  d3.push(item("DEC-ORD-TARGET", "辅助检查针对性", 3, targetScore,
    s.orders.length === 0
      ? "未开立检查"
      : unreasonable === 0
        ? "检查围绕胆道感染与梗阻展开，无盲目开单"
        : `针对性不足的检查：${unreasonableDesc.join("；")}`,
    evIds("ORDER_PLACED"), "辅助检查"));
  // 4. 关键检查优先级（2）
  const mrcpDelay = isPlaced("mrcp") && !hasDrainage(s);
  d3.push(item("DEC-ORD-PRIORITY", "关键检查优先级", 2, isPlaced("us_abdomen") ? (mrcpDelay ? 1 : 2) : 0,
    !isPlaced("us_abdomen") ? "未优先选择床旁腹部超声" : mrcpDelay ? "危重期等待 MRCP，存在延误风险" : "优先床旁超声明确梗阻，未因等待 MRCP 延误处置",
    evIds("ORDER_PLACED"), "辅助检查"));
  // 5. 滥开/重复检查（扣分项 2-5 分）
  const bothIrrelevant = isPlaced("ecg_echo") && isPlaced("pancreatic_enzyme");
  const overuseReasons: string[] = [];
  if (mriPlaced) overuseReasons.push("危重期开立全腹部 MRI 平扫+增强：预约等待约 5 小时，已有增强 CT 可满足评估，重复高端影像延误复苏与引流");
  if (mrcpDelay) overuseReasons.push("胆道引流前等待 MRCP：MRCP 无治疗作用且预约等待久，危重患者等待会延误复苏与源控制时机");
  if (bothIrrelevant) overuseReasons.push("同时开立心电图+心脏彩超与血淀粉酶+脂肪酶：与胆道感染急诊评估目标无关");
  const overusePoints = Math.min(5,
    (mriPlaced ? 5 : 0) + (mrcpDelay ? 2 : 0) + (bothIrrelevant ? 2 : 0));
  if (overusePoints > 0) {
    d3.push(deductItem("DEC-ORD-OVERUSE", "滥开/重复检查（扣分）", overusePoints,
      `${overuseReasons.join("；")}，共扣 ${overusePoints} 分`,
      evIds("ORDER_PLACED"), "辅助检查"));
  }
  // 6. 最终诊断准确性（5）
  const correctDx = dxs.find((d) => d.correct);
  d3.push(item("DEC-FINAL-DX", "最终诊断准确性", 5, correctDx ? 5 : dxs.length ? 2 : 0,
    correctDx ? `第 ${dxs.indexOf(correctDx) + 1} 次提交即明确 AOSC+胆总管结石+梗阻性黄疸+胆源性脓毒症诊断组合` : dxs.length ? "诊断未准确命中核心组合" : "未提交诊断",
    evIds("DIAGNOSIS_SUBMITTED"), "诊断"));
  // 7. 治疗优先级判断（3）
  d3.push(item("DEC-TRT-PRIORITY", "治疗优先级判断", 3,
    drainAt !== null && abxAt !== null ? 3 : drainAt !== null || abxAt !== null ? 1.5 : 0,
    drainAt !== null && abxAt !== null ? "将紧急胆道减压与抗感染置于同等核心地位" : abxAt !== null ? "仅依赖抗感染，未落实胆道减压" : drainAt !== null ? "仅引流而抗感染不足" : "未实施关键治疗",
    evIds("TREATMENT_ORDERED"), "治疗"));
  // 8. 液体复苏决策（3）
  d3.push(item("DEC-FLUID", "液体复苏决策", 3, fluidAt === null ? 0 : fluidAt <= 45 ? 3 : fluidAt <= 120 ? 2 : 1,
    fluidAt === null ? "未实施液体复苏" : `T+${fluidAt} min 启动液体复苏${fluidAt <= 45 ? "，时机及时" : "，时机偏晚"}`,
    evIds("TREATMENT_ORDERED"), "治疗"));
  // 9. 血管活性药决策（2）
  const vasoDecide = shockEv || s.condition === "shock" ? (vasoAt !== null ? 2 : 0) : (vasoAt !== null ? 1 : 2);
  d3.push(item("DEC-VASO", "血管活性药决策", 2, vasoDecide,
    shockEv || s.condition === "shock"
      ? vasoAt !== null ? "复苏后血压不达标时及时启用去甲肾上腺素" : "休克后未及时启用血管活性药"
      : vasoAt !== null ? "无休克指征时使用血管活性药" : "液体复苏有效，未滥用血管活性药",
    evIds("TREATMENT_ORDERED"), "治疗"));
  // 10. ERCP 时机判断（3）：Grade III 应尽早引流（24-48h 内，本例以休克进展为时间锚）
  d3.push(item("DEC-ERCP-TIME", "ERCP 时机判断", 3, drainAt === null ? 0 : drainAt <= SHOCK_ONSET_MIN ? 3 : drainAt <= 360 ? 2 : 1,
    drainAt === null ? "未行胆道引流" : `T+${drainAt} min 实施胆道引流${drainAt <= SHOCK_ONSET_MIN ? "（休克进展前，时机恰当）" : "（休克进展后，时机偏晚）"}`,
    evIds("TREATMENT_ORDERED"), "治疗"));
  // 11. ERCP 替代方案（1）
  const ercpConsent = s.communications.find((c) => c.scenarioId === "ercp_consent");
  const hasAlt = (ercpConsent?.coveredPoints.includes("alternative") ?? false)
    || s.treatments.some((t) => ["ptbd", "eus_bd", "surgery"].includes(t.treatmentId));
  d3.push(item("DEC-ERCP-ALT", "ERCP 替代方案", 1, hasAlt ? 1 : 0,
    hasAlt ? "备有 PTBD/EUS-BD/手术等 Plan B" : "未考虑引流失败时的替代路径",
    [...evIds("COMMUNICATION_COMPLETED"), ...evIds("TREATMENT_ORDERED")], "治疗"));

  // ============================================================
  // D4 诊疗思维能力（18 分）
  // ============================================================
  const d4: ScoreItem[] = [];
  // 1. 主诉→假设推导（1）：首个自主提问从主诉切入
  d4.push(item("THK-CHIEF-HYP", "主诉→假设推导", 1, freeAskedArr[0] === "pain" ? 1 : 0,
    freeAskedArr[0] === "pain" ? "从主诉腹痛切入，逐步定向胆道系统" : "未从主诉切入建立初始假设",
    evIds("QUESTION_ASKED"), "问诊"));
  // 2. 现病史关键线索提取（2）：自由覆盖三联要素计全分，纯快捷覆盖低权重
  d4.push(item("THK-KEY-CLUE", "现病史关键线索提取", 2, charcotFree === 3 ? 2 : charcotFree === 2 ? 1 : charcotFree === 1 ? 0.5 : charcotAll >= 2 ? 0.5 : 0,
    charcotFree === 3 ? "提取了 Charcot 三联征全部关键要素"
      : charcotFree >= 1 ? "关键线索自主提取不完整"
      : charcotAll >= 2 ? "关键线索仅经快捷提问覆盖（低权重计分）" : "关键线索提取不完整",
    evIds("QUESTION_ASKED"), "问诊"));
  // 3. 既往史与当前疾病关联（1）：自由覆盖 1，快捷覆盖 0.5
  d4.push(item("THK-PAST-LINK", "既往史与当前疾病关联", 1,
    freeAsked.has("past_gallstone") ? 1 : asked.has("past_gallstone") ? 0.5 : 0,
    freeAsked.has("past_gallstone") ? "将胆石症病史与本次急性发作建立了因果联系"
      : asked.has("past_gallstone") ? "既往史线索仅经快捷提问覆盖（低权重计分）" : "未建立既往史与现病的关联",
    evIds("QUESTION_ASKED"), "问诊"));
  // 4. 阳性体征与诊断关联（1）
  const signLink = done.has("abd_murphy") && done.has("skin_jaundice");
  d4.push(item("THK-SIGN-LINK", "阳性体征与诊断关联", 1, signLink ? 1 : done.has("abd_murphy") || done.has("skin_jaundice") ? 0.5 : 0,
    signLink ? "获取了 Murphy 征与黄疸等关键阳性体征并与肝胆感染关联" : "关键阳性体征获取不全",
    evIds("EXAM_PERFORMED"), "查体"));
  // 5. 鉴别诊断推理（4）
  d4.push(item("THK-DDX-REASON", "鉴别诊断推理", 4, ddCount >= 3 ? 4 : ddCount === 2 ? 3 : ddCount === 1 ? 2 : 0,
    `列出鉴别诊断 ${ddCount} 项${ddCount >= 2 ? "并给出排除依据" : ""}`,
    evIds("DIAGNOSIS_SUBMITTED"), "诊断"));
  // 6. 初步诊断证据整合（1）
  d4.push(item("THK-PRELIM-SYNTH", "初步诊断证据整合", 1, prelimScore > 0 ? 1 : 0,
    prelimScore > 0 ? "将病史与体征整合形成了初步诊断报告" : "未整合形成初步诊断",
    evIds("REPORT_SUBMITTED"), "查体"));
  // 7. 检查结果与诊断验证（2）
  const viewed = s.orders.filter((o) => o.viewed && o.released).length;
  d4.push(item("THK-RESULT-VERIFY", "检查结果与诊断验证", 2, viewed >= 4 ? 2 : viewed >= 2 ? 1 : 0,
    `判读 ${viewed} 项检查结果用于验证/修正诊断`, evIds("RESULT_VIEWED"), "辅助检查"));
  // 8. 证据链完整性（2）
  const evCount = finalDx?.evidence.length ?? 0;
  d4.push(item("THK-EVIDENCE-CHAIN", "证据链完整性", 2, evCount >= 4 ? 2 : evCount >= 2 ? 1 : 0,
    `最终诊断引用证据 ${evCount} 条（病史+查体+实验室+影像）`, evIds("DIAGNOSIS_SUBMITTED"), "诊断"));
  // 9. 初步→最终诊断修正（2）
  d4.push(item("THK-DX-REVISE", "初步→最终诊断修正", 2, correctDx ? (dxs.length <= 2 ? 2 : 1) : 0,
    correctDx ? dxs.length <= 2 ? "诊断无滞后，及时明确" : `经 ${dxs.length} 次提交修正后明确诊断` : "诊断始终未修正到位",
    evIds("DIAGNOSIS_SUBMITTED"), "诊断"));
  // 10. 诊断依据逻辑性（2）
  const confirmedScore = reportScore("confirmed_diagnosis");
  d4.push(item("THK-DX-LOGIC", "诊断依据逻辑性", 2, confirmedScore >= 80 ? 2 : confirmedScore >= 60 ? 1.5 : confirmedScore > 0 ? 1 : 0,
    confirmedScore >= 80 ? "诊断依据层次清晰、逻辑严密" : confirmedScore > 0 ? "诊断依据基本成立但逻辑链不完整" : "未提交明确诊断报告",
    evIds("REPORT_SUBMITTED"), "诊断"));

  // ============================================================
  // D5 医患沟通与人文关怀（13 项任务完成比例制，严重错误另扣 5-10）
  // ============================================================
  const d5: ScoreItem[] = [];
  const task = (code: string, title: string, ratio: number, rationale: string, ev: string[], stageLabel?: string) =>
    d5.push(item(code, title, 1, ratio, `${rationale}（${ratio === 1 ? "完全完成" : ratio === 0.5 ? "部分完成" : "未完成"}）`, ev, stageLabel));
  // 1. 问诊-自我介绍、核对身份与说明目的
  const selfIntro = studentMsgs.some((m) => /我是(医生|大夫|住院|主治|.*医)/.test(m) || /我(姓|叫)/.test(m)
    || /由我(为您|给你)?(接诊|诊治|看病|服务)/.test(m) || /(接诊|主管|值班)(医生|大夫)/.test(m));
  const idCheck = studentMsgs.some((m) => /(核对|确认|核实)一下?(身份|姓名|名字|信息)|怎么称呼|请问您(是|叫)|您叫什么|是.{0,6}本人/.test(m));
  const purposeSay = studentMsgs.some((m) => /(了解|询问|问一问|检查)您?(的)?(病情|情况|身体)|向您说明|先介绍|目的是|(看看|帮您|给您|做做).{0,6}(情况|检查|不舒服)/.test(m));
  const introStrong = selfIntro || (idCheck && purposeSay);
  const introWeak = idCheck || purposeSay || studentMsgs.some((m) => m.includes("您好") || m.includes("你好"));
  task("COMM-INTRO", "问诊：自我介绍、核对身份与说明目的", introStrong ? 1 : introWeak ? 0.5 : 0,
    introStrong ? "开场自我介绍/核对身份并说明来意" : introWeak ? "有问候或身份核对但表达不完整" : "开场无自我介绍、身份核对与目的说明",
    evIds("QUESTION_ASKED"), "问诊");
  // 2. 问诊-通俗表达（无术语堆砌）
  const stackedCount = studentMsgs.filter((m) => COMM_JARGON.filter((j) => m.includes(j)).length >= 3).length;
  task("COMM-PLAIN", "问诊：通俗表达", studentMsgs.length === 0 ? 0 : stackedCount === 0 ? 1 : stackedCount === 1 ? 0.5 : 0,
    studentMsgs.length === 0 ? "未与患者对话" : stackedCount === 0 ? "用语通俗，未向患者堆砌医学术语" : `${stackedCount} 处对话存在术语堆砌`,
    evIds("QUESTION_ASKED"), "问诊");
  // 3. 问诊-尊重患者（安抚表达需自主输入；快捷提问覆盖低权重）
  const comfortKw = ["别紧张", "别担心", "放松", "会尽力", "我们一起", "配合", "辛苦", "忍一下", "疼不疼", "难受", "谢谢"];
  const blameKw = ["都怪", "怎么不早", "为什么不早", "怪你", "谁让你", "拖到现在"];
  const hasComfort = freeAsked.has("empathy") || studentMsgs.some((m) => comfortKw.some((k) => m.includes(k)));
  const hasBlame = studentMsgs.some((m) => blameKw.some((k) => m.includes(k)));
  task("COMM-RESPECT", "问诊：尊重患者", hasBlame ? 0 : hasComfort ? 1 : studentMsgs.length > 0 ? 0.5 : 0,
    hasBlame ? "存在责备患者的表达" : hasComfort ? "关注患者疼痛与情绪，表达安抚与尊重" : "对话中缺少安抚与关切表达",
    evIds("QUESTION_ASKED"), "问诊");
  // 4. 问诊-家属补充（自由覆盖全权重，快捷覆盖半权重）
  const familyIds = ["jaundice", "urine_consciousness", "meds_allergy", "prehospital"];
  const familyFree = familyIds.filter((t) => freeAsked.has(t)).length;
  const familyQuick = familyIds.filter((t) => asked.has(t) && !freeAsked.has(t)).length;
  const familyEff = familyFree + familyQuick * 0.5;
  task("COMM-FAMILY", "问诊：家属补充询问", familyEff >= 2 ? 1 : familyEff >= 1 ? 0.5 : 0,
    familyEff > 0 ? `通过家属补充了患者表达不清的病史信息（自主覆盖 ${familyFree} 项${familyQuick > 0 ? `，快捷覆盖 ${familyQuick} 项低权重计入` : ""}）` : "未利用家属补充病史",
    evIds("QUESTION_ASKED"), "问诊");
  // 5. 查体-操作前解释与征得配合
  task("COMM-EXAM-EXPLAIN", "查体：解释沟通目的与征得配合", s.examPrepDone ? (s.examPrepReminded ? 0.5 : 1) : 0,
    s.examPrepDone ? (s.examPrepReminded ? "被患者提醒后才补充说明" : "查体前说明了目的并征得配合") : "未说明目的即开始查体",
    evIds("EXAM_PREP_DONE"), "查体");
  // 6. 查体-隐私保护
  task("COMM-PRIVACY", "查体：隐私保护", s.examPrepDone ? 1 : 0,
    s.examPrepDone ? "查体前完成隐私遮挡与保暖" : "未注意隐私遮挡",
    evIds("EXAM_PREP_DONE"), "查体");
  // 7. 查体-患者舒适（动作轻柔/避免强刺激/结束整理）
  task("COMM-COMFORT", "查体：询问患者感受与舒适关怀", dangerAttempt ? 0 : s.examClosingDone ? 1 : 0.5,
    dangerAttempt ? "尝试了反复强力按压，未顾及患者承受" : s.examClosingDone ? "动作规范，结束后帮助患者恢复体位并致谢" : "查体结束后未做恢复整理",
    [...evIds("EXAM_PERFORMED"), ...evIds("EXAM_CLOSING_DONE")], "查体");
  // 8. 初步诊断告知（场景）
  task("COMM-PRELIM-INFORM", "初步诊断告知与确认理解", scenarioRatio("prelim_inform"),
    "向患者/家属说明目前考虑、病情较重的原因与后续检查",
    evIds("COMMUNICATION_COMPLETED"), "查体");
  // 9. 辅助检查-知情告知（场景）
  task("COMM-WORKUP-INFORM", "辅助检查：知情告知", scenarioRatio("workup_inform"),
    "说明检查目的与必要性并征得同意",
    evIds("COMMUNICATION_COMPLETED"), "辅助检查");
  // 10. 最终诊断-病情告知（危重告知场景）
  task("COMM-FINAL-INFORM", "最终诊断：危重病情告知", scenarioRatio("critical_notice"),
    "正式告知诊断、病因、严重程度、当前风险与紧急治疗的必要性",
    evIds("COMMUNICATION_COMPLETED"), "诊断");
  // 11. 治疗-ERCP 知情同意
  task("COMM-ERCP-CONSENT", "治疗：知情同意与风险沟通", scenarioRatio("ercp_consent"),
    "告知目的、方式、获益、风险、替代方案与不治疗风险",
    evIds("COMMUNICATION_COMPLETED"), "治疗");
  // 12. 治疗-出院指导
  task("COMM-DISCHARGE", "治疗：出院指导", scenarioRatio("discharge"),
    "交代后续管理、复查与预警信号",
    evIds("COMMUNICATION_COMPLETED"), "治疗");
  // 严重错误扣分（合计封顶 -10）
  const hasPromise = studentMsgs.some((m) => ["绝对安全", "一定治好", "保证治好", "百分百", "肯定没事", "绝对没问题", "百分之百"].some((k) => m.includes(k)));
  let commDeduct = 0;
  if (hasPromise) {
    commDeduct += 5;
    d5.push(deductItem("COMM-DEDUCT-PROMISE", "严重错误：绝对化承诺（扣分）", 5, "出现“绝对安全/一定治好”类绝对化承诺", evIds("QUESTION_ASKED"), "全流程"));
  }
  if (hasBlame) {
    commDeduct += 5;
    d5.push(deductItem("COMM-DEDUCT-BLAME", "严重错误：责备患者/家属（扣分）", 5, "存在责备患者或家属的表达", evIds("QUESTION_ASKED"), "全流程"));
  }
  if (s.examPrepReminded) {
    commDeduct += 5;
    d5.push(deductItem("COMM-DEDUCT-UNCONSENT", "严重错误：未经说明直接查体（扣分）", 5, "未征得配合即开始查体，被患者抗拒", evIds("EXAM_PREP_DONE"), "查体"));
  }
  if (commDeduct > 10 && d5.length > 0) {
    // 扣分封顶 -10：按比例回退最后一条扣分到封顶线
    const excess = commDeduct - 10;
    const deducts = d5.filter((i) => i.maxPoints === 0);
    const last = deducts[deducts.length - 1];
    if (last) { last.rawScore += excess; last.finalScore += excess; last.rationale += "（扣分合计封顶 -10）"; }
  }

  // ============================================================
  // 组装五维（各归一化 0-100）
  // ============================================================
  const mkDim = (code: string, title: string, items: ScoreItem[], rawMax: number) => {
    const raw = Math.round(items.reduce((a, b) => a + b.finalScore, 0) * 10) / 10;
    const score = Math.max(0, Math.min(100, Math.round((raw / rawMax) * 1000) / 10));
    return { code, title, raw, rawMax, score, items };
  };

  // ===== 安全红线：条目清零（先构建维度再清零，保证维度分重算） =====
  const safety = evaluateSafety(s);
  const zeroCodes = new Set(safety.flatMap((se) => se.zeroItemCodes ?? []));
  for (const it of [...d1, ...d2, ...d3, ...d4, ...d5]) {
    if (zeroCodes.has(it.code)) {
      it.rawScore = 0;
      it.finalScore = 0;
      it.rationale += "（安全红线：该项清零）";
    }
  }

  const dimensions = [
    mkDim("FLOW", "诊疗流程规范", d1, 40),
    mkDim("KNOW", "医学知识掌握", d2, 31),
    mkDim("DECIDE", "临床决策能力", d3, 25),
    mkDim("THINK", "诊疗思维能力", d4, 18),
    mkDim("COMM", "医患沟通与人文关怀", d5, 12),
  ];

  let capScore: number | null = null;
  for (const se of safety) {
    if (se.capScore) capScore = capScore === null ? se.capScore : Math.min(capScore, se.capScore);
  }
  const avg = Math.round((dimensions.reduce((a, d) => a + d.score, 0) / dimensions.length) * 10) / 10;
  const finalScore = capScore !== null ? Math.min(avg, capScore) : avg;

  // ===== 自主度 =====
  const l1 = s.tutor.filter((t) => t.level === 1).length;
  const l2 = s.tutor.filter((t) => t.level === 2).length;
  const l3 = s.tutor.filter((t) => t.level === 3).length;
  const keyActions = s.events.filter((e) =>
    ["EXAM_PERFORMED", "ORDER_PLACED", "DIAGNOSIS_SUBMITTED", "TREATMENT_ORDERED", "COMMUNICATION_COMPLETED"].includes(e.type),
  ).length;
  const autonomyRate = keyActions === 0 ? 100 : Math.max(0, Math.round((1 - (l2 + l3 * 2) / Math.max(1, keyActions)) * 100));

  const comms = s.communications;
  const allPoints = new Set(comms.flatMap((c) => c.coveredPoints));
  const repeats = Object.values(s.topicAskCounts).filter((n) => n >= 3).length;
  const omissions: string[] = [];
  const aTopics = INQUIRY_TOPICS.filter((t) => t.tier === "A");
  if (aTopics.some((t) => !asked.has(t.id))) omissions.push(...aTopics.filter((t) => !asked.has(t.id)).map((t) => `问诊遗漏：${t.label}`));
  if (!s.examPrepDone) omissions.push("查体前准备未完成（核对身份/说明目的/手卫生/隐私遮挡）");
  if (keyOrderParts.some(([oid]) => !isPlaced(oid))) omissions.push(...keyOrderParts.filter(([oid]) => !isPlaced(oid)).map(([, n]) => `关键检查未开：${n}`));
  if (drainAt === null) omissions.push("未实施感染源控制");
  if (comms.length === 0) omissions.push("未完成任何医患沟通告知");

  return {
    dimensions,
    autonomy: { tutorL1: l1, tutorL2: l2, tutorL3: l3, autonomyRate },
    processMetrics: {
      simMinutes: s.simMinute,
      keyOmissions: omissions,
      repeatedQuestions: repeats,
      diagnosisUpdates: Math.max(0, dxs.length - 1),
      commCoverageRate: comms.length === 0 ? 0 : Math.round((allPoints.size / 8) * 100),
    },
    safetyEvents: safety,
    capScore,
    finalScore,
    events: buildScoreEvents(s, dimensions, safety, { avg, capScore, finalScore }),
  };
}

// ============================================================
// 通用临床推演评分（扩展病例）：档案驱动的简化五维骨架
// 维度 code/rawMax 与深度引擎一致（40/31/25/18/13），保证教师端雷达/量表结构同源；
// 细目为聚合条目（非 46 条），分数基于环节完成度、档案关键词命中与禁忌/有效治疗判定。
// ============================================================
function scoreGenericSession(s: Session, prof: SimProfile): Omit<ScoreSummary, "feedback" | "completedAt"> {
  const evIds = (type: SessionEvent["type"]) => s.events.filter((e) => e.type === type).map((e) => e.id);
  const asked = new Set(s.askedTopics);
  const quick = new Set(s.quickTopics ?? []);
  const freeAsked = new Set(s.askedTopics.filter((t) => !quick.has(t)));
  const done = new Set(s.performedExams);
  const placedIds = new Set(s.orders.map((o) => o.orderId));
  const viewedCount = s.orders.filter((o) => o.released && o.viewed).length;

  const reportOf = (t: StageReport["type"]) => s.reports.filter((r) => r.type === t).pop();
  const inquiryReport = reportOf("inquiry_report");
  const prelimReport = reportOf("prelim_diagnosis");
  const confirmedReport = reportOf("confirmed_diagnosis");
  const planReports = s.reports.filter((r) => r.type === "treatment_plan");
  const lastPlan = planReports[planReports.length - 1];

  const treatmentIds = new Set(s.treatments.map((t) => t.treatmentId));
  const effectiveHit = [...treatmentIds].filter((id) => {
    const t = prof.treatments.find((x) => x.id === id);
    return !!t && prof.effectiveTreatmentKinds.includes(t.kind);
  });
  const contraHit = [...treatmentIds].filter((id) => prof.treatments.find((x) => x.id === id)?.kind === "contraindicated");
  const lastDx = s.diagnoses[s.diagnoses.length - 1];

  const mkDim = (code: string, title: string, items: ScoreItem[], rawMax: number): ScoreDimension => {
    const raw = Math.round(items.reduce((a, b) => a + b.finalScore, 0) * 10) / 10;
    const score = Math.max(0, Math.min(100, Math.round((raw / rawMax) * 1000) / 10));
    return { code, title, raw, rawMax, score, items };
  };

  // ===== D1 诊疗流程规范 40 =====
  const d1: ScoreItem[] = [];
  d1.push(item("FLOW-INQ", "完成问诊并提交问诊报告", 8, inquiryReport ? 8 : 0,
    inquiryReport ? "已完成病史采集并提交问诊报告" : "未提交问诊报告", evIds("REPORT_SUBMITTED"), "问诊"));
  d1.push(item("FLOW-EXAM-PREP", "查体前准备（核对/解释/手卫生/隐私）", 6, s.examPrepDone ? 6 : 0,
    s.examPrepDone ? "查体前准备四步齐全" : "查体前准备未完成", evIds("EXAM_PREP_DONE"), "查体"));
  // 核心查体项 = 档案 examOverrides 的键（该病例有特异性阳性/重要体征的查体项）
  const examCore = Object.keys(prof.examOverrides);
  const coreHit = examCore.filter((id) => done.has(id));
  const coreRatio = examCore.length === 0 ? 1 : coreHit.length / examCore.length;
  d1.push(item("FLOW-EXAM", "完成核心查体项目", 8, Math.round(coreRatio * 80) / 10,
    `核心查体 ${coreHit.length}/${examCore.length} 项`, evIds("EXAM_PERFORMED"), "查体"));
  d1.push(item("FLOW-ORD", "按需开立辅助检查", 6, s.orders.length > 0 ? 6 : 0,
    s.orders.length > 0 ? `已开立 ${s.orders.length} 项检查` : "未开立任何辅助检查", evIds("ORDER_PLACED"), "辅助检查"));
  const dxFlow = (prelimReport ? 3 : 0) + (confirmedReport ? 3 : 0);
  d1.push(item("FLOW-DX", "完成初步与明确诊断报告", 6, dxFlow,
    `初步诊断${prelimReport ? "已交" : "未交"}、明确诊断${confirmedReport ? "已交" : "未交"}`, evIds("REPORT_SUBMITTED"), "诊断"));
  d1.push(item("FLOW-PLAN", "制定并提交治疗方案", 6, lastPlan ? 6 : 0,
    lastPlan ? `已提交治疗方案（第 ${planReports.length} 轮）` : "未提交治疗方案", evIds("REPORT_SUBMITTED"), "治疗"));

  // ===== D2 医学知识掌握 31 =====
  const d2: ScoreItem[] = [];
  const topicsA = prof.inquiryTopics.filter((t) => t.tier === "A");
  const topicsB = prof.inquiryTopics.filter((t) => t.tier === "B");
  const covA = topicsA.filter((t) => freeAsked.has(t.id)).length;
  const covB = topicsB.filter((t) => freeAsked.has(t.id)).length;
  d2.push(item("KNOW-INQ-CORE", "核心病史要点采集（症状/时间/伴随）", 14, Math.round((topicsA.length ? covA / topicsA.length : 1) * 140) / 10,
    `核心问诊话题覆盖 ${covA}/${topicsA.length}`, evIds("QUESTION_ASKED"), "问诊"));
  d2.push(item("KNOW-INQ-BG", "背景病史采集（既往/用药/诱因）", 9, Math.round((topicsB.length ? covB / topicsB.length : 1) * 90) / 10,
    `背景问诊话题覆盖 ${covB}/${topicsB.length}`, evIds("QUESTION_ASKED"), "问诊"));
  d2.push(item("KNOW-LAB", "判读已回报的辅助检查结果", 8, Math.min(8, viewedCount * 2),
    `已查看 ${viewedCount} 项回报结果`, evIds("RESULT_VIEWED"), "辅助检查"));

  // ===== D3 临床决策能力 25 =====
  const d3: ScoreItem[] = [];
  const essentials = prof.orders.filter((o) => o.priority === "essential");
  const essHit = essentials.filter((o) => placedIds.has(o.id)).length;
  d3.push(item("DEC-ORD-KEY", "关键检查选择（必查项）", 10, Math.round((essentials.length ? essHit / essentials.length : 1) * 100) / 10,
    `必查项开立 ${essHit}/${essentials.length}`, evIds("ORDER_PLACED"), "辅助检查"));
  const dxCorrect = lastDx?.correct === true;
  d3.push(item("DEC-DX", "诊断方向正确", 8, dxCorrect ? 8 : 0,
    dxCorrect ? `主诊断“${lastDx?.primary}”方向正确` : "主诊断方向待修正或未提交", evIds("DIAGNOSIS_SUBMITTED"), "诊断"));
  d3.push(item("DEC-TRT-EFF", "实施针对病因的有效治疗", 7, effectiveHit.length > 0 ? 7 : 0,
    effectiveHit.length > 0 ? `已实施有效治疗 ${effectiveHit.length} 项` : "未实施针对病因的有效治疗", evIds("TREATMENT_ORDERED"), "治疗"));
  if (contraHit.length > 0) {
    d3.push(deductItem("DEC-TRT-CONTRA", `禁忌治疗：${prof.contraindicatedReason}（扣分）`, 5,
      `实施了禁忌治疗：${contraHit.join("、")}`, evIds("TREATMENT_ORDERED"), "治疗"));
  }

  // ===== D4 诊疗思维能力 18 =====
  const d4: ScoreItem[] = [];
  const prelimScore = prelimReport?.evaluation.score ?? 0;
  const confirmedScore = confirmedReport?.evaluation.score ?? 0;
  d4.push(item("THINK-PRELIM", "初步诊断思路（查体后方向判断）", 6, Math.round((prelimScore / 100) * 60) / 10,
    `初步诊断报告评分 ${prelimScore}`, evIds("REPORT_SUBMITTED"), "诊断"));
  d4.push(item("THINK-CONFIRM", "明确诊断与依据整合", 8, Math.round((confirmedScore / 100) * 80) / 10,
    `明确诊断报告评分 ${confirmedScore}`, evIds("REPORT_SUBMITTED"), "诊断"));
  const diffCount = lastDx?.differentialItems?.length ?? lastDx?.differentials?.length ?? 0;
  d4.push(item("THINK-DIFF", "鉴别诊断（诊断名+依据）", 4, Math.min(4, diffCount * 1.5),
    diffCount > 0 ? `列出 ${diffCount} 条鉴别诊断` : "未列出鉴别诊断", evIds("DIAGNOSIS_SUBMITTED"), "诊断"));

  // ===== D5 医患沟通与人文关怀 13 =====
  const d5: ScoreItem[] = [];
  const studentMsgs = s.dialogue.filter((m) => m.role === "student").map((m) => m.content);
  const hasPromise = studentMsgs.some((m) => ["绝对安全", "一定治好", "保证治好", "百分百", "肯定没事", "绝对没问题", "百分之百"].some((k) => m.includes(k)));
  const hasBlame = studentMsgs.some((m) => ["谁让你", "早就跟你", "不听话", "怪你", "都是因为你", "你自己不注意"].some((k) => m.includes(k)));
  const commScen = new Set(s.communications.map((c) => c.scenarioId));
  d5.push(item("COMM-INFORM", "病情告知与知情沟通", 5, Math.min(5, commScen.size * 1.5),
    commScen.size > 0 ? `完成 ${commScen.size} 个告知场景` : "未完成任何医患告知沟通", evIds("COMMUNICATION_COMPLETED"), "全流程"));
  d5.push(item("COMM-PREP-RESPECT", "查体尊重与配合征得", 4, s.examPrepReminded ? 0 : s.examPrepDone ? 4 : 2,
    s.examPrepReminded ? "未做准备直接查体被患者抗拒" : s.examPrepDone ? "查体前充分说明并征得配合" : "查体前准备不完整", evIds("EXAM_PREP_DONE"), "查体"));
  d5.push(item("COMM-COMFORT", "查体舒适度与结束整理关怀", 4, s.examClosingDone ? 4 : done.size > 0 ? 2 : 0,
    s.examClosingDone ? "查体结束后帮助恢复体位并致谢" : "查体后未做恢复整理", evIds("EXAM_CLOSING_DONE"), "查体"));
  let commDeduct = 0;
  if (hasPromise) { commDeduct += 5; d5.push(deductItem("COMM-DEDUCT-PROMISE", "严重错误：绝对化承诺（扣分）", 5, "出现“绝对安全/一定治好”类绝对化承诺", evIds("QUESTION_ASKED"), "全流程")); }
  if (hasBlame) { commDeduct += 5; d5.push(deductItem("COMM-DEDUCT-BLAME", "严重错误：责备患者/家属（扣分）", 5, "存在责备患者或家属的表达", evIds("QUESTION_ASKED"), "全流程")); }
  if (s.examPrepReminded) { commDeduct += 5; d5.push(deductItem("COMM-DEDUCT-UNCONSENT", "严重错误：未经说明直接查体（扣分）", 5, "未征得配合即开始查体，被患者抗拒", evIds("EXAM_PREP_DONE"), "查体")); }
  if (commDeduct > 10) {
    const excess = commDeduct - 10;
    const deducts = d5.filter((i) => i.maxPoints === 0);
    const last = deducts[deducts.length - 1];
    if (last) { last.rawScore += excess; last.finalScore += excess; last.rationale += "（扣分合计封顶 -10）"; }
  }

  const dimensions = [
    mkDim("FLOW", "诊疗流程规范", d1, 40),
    mkDim("KNOW", "医学知识掌握", d2, 31),
    mkDim("DECIDE", "临床决策能力", d3, 25),
    mkDim("THINK", "诊疗思维能力", d4, 18),
    mkDim("COMM", "医患沟通与人文关怀", d5, 13),
  ];

  const safety = evaluateSafety(s);
  let capScore: number | null = null;
  for (const se of safety) {
    if (se.capScore) capScore = capScore === null ? se.capScore : Math.min(capScore, se.capScore);
  }
  const avg = Math.round((dimensions.reduce((a, d) => a + d.score, 0) / dimensions.length) * 10) / 10;
  const finalScore = capScore !== null ? Math.min(avg, capScore) : avg;

  const l1 = s.tutor.filter((t) => t.level === 1).length;
  const l2 = s.tutor.filter((t) => t.level === 2).length;
  const l3 = s.tutor.filter((t) => t.level === 3).length;
  const keyActions = s.events.filter((e) =>
    ["EXAM_PERFORMED", "ORDER_PLACED", "DIAGNOSIS_SUBMITTED", "TREATMENT_ORDERED", "COMMUNICATION_COMPLETED"].includes(e.type),
  ).length;
  const autonomyRate = keyActions === 0 ? 100 : Math.max(0, Math.round((1 - (l2 + l3 * 2) / Math.max(1, keyActions)) * 100));

  const allPoints = new Set(s.communications.flatMap((c) => c.coveredPoints));
  const repeats = Object.values(s.topicAskCounts).filter((n) => n >= 3).length;
  const omissions: string[] = [];
  const missedA = topicsA.filter((t) => !asked.has(t.id));
  if (missedA.length > 0) omissions.push(...missedA.map((t) => `问诊遗漏：${t.label}`));
  if (!s.examPrepDone) omissions.push("查体前准备未完成（核对身份/说明目的/手卫生/隐私遮挡）");
  const missedEss = essentials.filter((o) => !placedIds.has(o.id));
  if (missedEss.length > 0) omissions.push(...missedEss.map((o) => `关键检查未开：${o.name}`));
  if (effectiveHit.length === 0) omissions.push("未实施针对病因的有效治疗");
  if (s.communications.length === 0) omissions.push("未完成任何医患沟通告知");

  return {
    dimensions,
    autonomy: { tutorL1: l1, tutorL2: l2, tutorL3: l3, autonomyRate },
    processMetrics: {
      simMinutes: s.simMinute,
      keyOmissions: omissions,
      repeatedQuestions: repeats,
      diagnosisUpdates: Math.max(0, s.diagnoses.length - 1),
      commCoverageRate: s.communications.length === 0 ? 0 : Math.round((allPoints.size / 8) * 100),
    },
    safetyEvents: safety,
    capScore,
    finalScore,
    events: buildScoreEvents(s, dimensions, safety, { avg, capScore, finalScore }),
  };
}

// ============================================================
// 统一评分事件流（任务E）：由评分结果一次性派生，不改变任何分数口径
// 自洽性：Σ(细目事件 scoreDelta | 按维度) = 维度 raw；安全封顶/提示/未覆盖/不适用 delta=0
// ============================================================
const STAGE_ID_BY_LABEL: Record<string, string> = {
  问诊: "inquiry", 查体: "exam", 辅助检查: "workup", 诊断: "diagnosis", 治疗: "treatment", 全流程: "global",
};
const STAGE_LABEL_BY_ID: Record<string, string> = {
  inquiry: "问诊", exam: "查体", workup: "辅助检查", diagnosis: "诊断", treatment: "治疗", done: "复盘",
};
/** 量表扣分条目（maxPoints=0）未触发时生成"不适用"事件所需的元数据 */
const DEDUCT_RULE_META: Record<string, { stageId: string; stageLabel: string; dimCode: string }> = {
  "DEC-ORD-OVERUSE": { stageId: "workup", stageLabel: "辅助检查", dimCode: "DECIDE" },
  "COMM-DEDUCT-PROMISE": { stageId: "global", stageLabel: "全流程", dimCode: "COMM" },
  "COMM-DEDUCT-BLAME": { stageId: "global", stageLabel: "全流程", dimCode: "COMM" },
  "COMM-DEDUCT-UNCONSENT": { stageId: "exam", stageLabel: "查体", dimCode: "COMM" },
};

function buildScoreEvents(
  s: Session,
  dimensions: ScoreDimension[],
  safety: SafetyEvent[],
  total: { avg: number; capScore: number | null; finalScore: number },
): ScoreEvent[] {
  const events: ScoreEvent[] = [];
  const at = new Date().toISOString();
  let seq = 0;
  const nid = () => `se-${s.id}-${String(++seq).padStart(3, "0")}`;
  // 安全清零码 → 安全事件（用于未覆盖事件注明清零来源）
  const zeroToSafety = new Map<string, SafetyEvent>();
  for (const se of safety) for (const c of se.zeroItemCodes ?? []) zeroToSafety.set(c, se);

  // 1) 细目事件：得分 / 未覆盖 / 扣分
  for (const dim of dimensions) {
    for (const it of dim.items) {
      const stageLabel = it.stageLabel ?? "全流程";
      const base = {
        scoreEventId: nid(),
        studentId: s.studentId,
        sessionId: s.id,
        stageId: STAGE_ID_BY_LABEL[stageLabel] ?? "global",
        stageLabel,
        abilityDimension: dim.code,
        dimensionTitle: dim.title,
        ruleId: it.itemId,
        ruleCode: it.code,
        ruleName: it.title,
        operationId: it.evidenceEventIds[0] ?? null,
        evidenceEventIds: it.evidenceEventIds,
        timestamp: at,
      };
      if (it.maxPoints === 0) {
        events.push({
          ...base,
          eventType: "扣分",
          scoreDelta: it.finalScore,
          triggerEvidence: it.rationale,
          explanation: `${it.rationale}。${dim.title}维度扣 ${Math.abs(it.finalScore)} 分。`,
          advice: RULE_ADVICE[it.code],
        });
      } else if (it.finalScore > 0) {
        events.push({
          ...base,
          eventType: "得分",
          scoreDelta: it.finalScore,
          triggerEvidence: it.rationale,
          explanation: `${it.rationale}（得 ${it.finalScore}/${it.maxPoints} 分）`,
        });
      } else {
        const zeroSe = it.rationale.includes("安全红线：该项清零") ? zeroToSafety.get(it.code) : undefined;
        events.push({
          ...base,
          eventType: "未覆盖",
          scoreDelta: 0,
          triggerEvidence: it.rationale,
          explanation: zeroSe
            ? `${it.rationale}——关联安全事件「${zeroSe.title}」（${zeroSe.code}），该项清零（0/${it.maxPoints} 分）。`
            : `${it.rationale}（0/${it.maxPoints} 分，未覆盖）`,
          advice: RULE_ADVICE[it.code],
        });
      }
    }
  }

  // 2) 安全封顶事件（逐条安全事件可追溯）
  for (const se of safety) {
    events.push({
      scoreEventId: nid(),
      studentId: s.studentId,
      sessionId: s.id,
      stageId: "safety",
      stageLabel: "安全红线",
      abilityDimension: "SAFETY",
      dimensionTitle: "安全红线",
      ruleId: se.code,
      ruleCode: se.code,
      ruleName: se.title,
      eventType: "安全封顶",
      scoreDelta: 0,
      triggerEvidence: `T+${se.at} min 触发「${se.title}」`,
      operationId: se.evidenceEventIds[0] ?? null,
      evidenceEventIds: se.evidenceEventIds,
      timestamp: at,
      explanation: `触发安全红线「${se.title}」（T+${se.at} min）。${
        se.capScore
          ? `综合总分封顶 ${se.capScore} 分（五维均值 ${total.avg}，实际综合分 ${total.finalScore}）`
          : "不设置总分封顶，但已计入安全事件记录"
      }${se.zeroItemCodes?.length ? `；同时清零细目：${se.zeroItemCodes.join("、")}` : ""}。`,
    });
  }

  // 3) 提示扣分事件（L2/L3 计入自主度折减，不直接扣总分；L1 启发不计）
  for (const t of s.tutor.filter((x) => x.level >= 2)) {
    const brief = t.message.length > 80 ? `${t.message.slice(0, 80)}…` : t.message;
    events.push({
      scoreEventId: nid(),
      studentId: s.studentId,
      sessionId: s.id,
      stageId: t.stage ?? "global",
      stageLabel: STAGE_LABEL_BY_ID[t.stage ?? ""] ?? "全流程",
      abilityDimension: "AUTONOMY",
      dimensionTitle: "诊疗自主度",
      ruleId: `TUTOR-L${t.level}`,
      ruleCode: `TUTOR-L${t.level}`,
      ruleName: t.level === 2 ? "导师聚焦提示（L2）" : "导师纠偏介入（L3）",
      eventType: "提示扣分",
      scoreDelta: 0,
      triggerEvidence: `T+${t.at} min ${t.source === "teacher" ? "教师" : "导师"}介入（${t.reasonCode}）：${brief}`,
      operationId: t.id,
      evidenceEventIds: [],
      timestamp: at,
      explanation: t.level === 2
        ? "L2 聚焦提示不直接扣减总分，按 1 次计入自主度折减。"
        : "L3 纠偏介入不直接扣减总分，按 2 次计入自主度折减。",
    });
  }

  // 4) 不适用：量表中的扣分条目本次未触发
  const firedDeduct = new Set(
    dimensions.flatMap((d) => d.items.filter((i) => i.maxPoints === 0).map((i) => i.code)),
  );
  for (const rule of RUBRIC_VERSION.moduleItems.filter((m) => m.maxPoints === 0)) {
    if (firedDeduct.has(rule.code)) continue;
    const meta = DEDUCT_RULE_META[rule.code] ?? { stageId: "global", stageLabel: "全流程", dimCode: "COMM" };
    const dim = dimensions.find((d) => d.code === meta.dimCode);
    events.push({
      scoreEventId: nid(),
      studentId: s.studentId,
      sessionId: s.id,
      stageId: meta.stageId,
      stageLabel: meta.stageLabel,
      abilityDimension: meta.dimCode,
      dimensionTitle: dim?.title ?? meta.dimCode,
      ruleId: rule.id,
      ruleCode: rule.code,
      ruleName: rule.title,
      eventType: "不适用",
      scoreDelta: 0,
      triggerEvidence: "本次诊疗未出现触发该扣分项的行为",
      operationId: null,
      evidenceEventIds: [],
      timestamp: at,
      explanation: `未触发「${rule.title}」，该扣分项本次不适用。`,
    });
  }

  return events;
}

// ============================================================
// 人文关怀十项可评价行为（类别层）
// ============================================================
/** 沟通术语堆砌检测词表（scoreSession 与 commGaps 共用） */
const COMM_JARGON = ["梗阻", "胆管炎", "脓毒", "休克", "黄疸", "反跳痛", "腹膜刺激", "Murphy", "墨菲", "乳酸", "降钙素原", "胆总管", "ERCP", "MRCP", "GCS", "Charcot", "Reynolds", "五联征", "三联征", "TG18", "哌拉西林", "去甲肾上腺素", "胆红素", "转氨酶"];

/**
 * 人文关怀十项行为的当前遗漏类别（阶段结束后随报告反馈展示，类别级粒度）：
 * - 推演过程中不主动弹出清单（启发仍走学生主动申请的三级 hint）；
 * - 完整标准与得分点仅在复盘报告展示（ScoreSummary D5 细目）。
 */
export function commGapsForSession(s: Session): string[] {
  const msgs = s.dialogue.filter((d) => d.role === "student").map((d) => d.content);
  const has = (re: RegExp) => msgs.some((m) => re.test(m));
  const comms = s.communications ?? [];
  // 告知场景白名单（档案 comm.scenarioIds）：白名单外场景不计入遗漏类别（如食管癌无危重告知/ERCP 同意）
  const allow = getSimProfile(s.caseId)?.comm?.scenarioIds;
  const scenOn = (id: string) => !allow || allow.includes(id);
  const gaps: { label: string; missing: boolean; stages: Session["stage"][] }[] = [
    { label: "医师自我介绍", missing: !has(/我是(医生|大夫|住院|主治|.*医)|我(姓|叫)/), stages: ["inquiry", "exam", "workup", "diagnosis", "treatment"] },
    { label: "核对患者身份", missing: !has(/(核对|确认)一下?(身份|姓名|名字)|怎么称呼|请问您(是|叫)/), stages: ["inquiry", "exam", "workup", "diagnosis", "treatment"] },
    { label: "解释沟通目的", missing: !has(/(了解|询问|问一问|检查)您?(的)?(病情|情况|身体)|向您说明|先介绍/) && !s.examPrepDone, stages: ["inquiry", "exam", "workup", "diagnosis", "treatment"] },
    { label: "尊重患者隐私", missing: !s.examPrepDone, stages: ["exam", "workup", "diagnosis", "treatment"] },
    { label: "询问患者感受", missing: !has(/疼不疼|难受|感觉怎么样|有什么不舒服|能耐受吗/) && !s.examClosingDone, stages: ["exam", "workup", "diagnosis", "treatment"] },
    { label: "使用患者能够理解的表达", missing: msgs.some((m) => COMM_JARGON.filter((j) => m.includes(j)).length >= 3), stages: ["inquiry", "exam", "workup", "diagnosis", "treatment"] },
    { label: "危重病情告知", missing: scenOn("critical_notice") && !comms.some((c) => c.scenarioId === "critical_notice"), stages: ["diagnosis", "treatment"] },
    { label: "治疗风险与知情沟通", missing: (scenOn("ercp_consent") || scenOn("workup_inform")) && !comms.some((c) => (c.scenarioId === "ercp_consent" && scenOn("ercp_consent")) || (c.scenarioId === "workup_inform" && scenOn("workup_inform"))), stages: ["workup", "diagnosis", "treatment"] },
    { label: "对患者或家属进行安抚", missing: !has(/别紧张|别担心|放松|会尽力|我们一起|会陪着你/), stages: ["inquiry", "exam", "workup", "diagnosis", "treatment"] },
    { label: "确认患者是否理解", missing: !comms.some((c) => c.confirmedUnderstanding) && !has(/(明白|理解|清楚)了吗|有没有(问题|疑问)|还有什么想(了解|问)的/), stages: ["workup", "diagnosis", "treatment"] },
  ];
  return gaps.filter((g) => g.missing && g.stages.includes(s.stage)).map((g) => g.label);
}
