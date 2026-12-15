// ============================================================
// 事件可读化（教师端/复盘共用）：事件 → 中文描述 + 证据索引
// 只读映射，不下发引擎内部细节
// ============================================================
import type { EventType, Session, SessionEvent } from "@/lib/domain/types";

/** 操作轨迹：事件白名单可读化 */
export function describeEvent(e: SessionEvent): string {
  const p = e.payload as Record<string, unknown>;
  const str = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
  const num = (k: string) => (typeof p[k] === "number" ? (p[k] as number) : null);
  const cut = (t: string, n = 24) => (t.length > n ? `${t.slice(0, n)}…` : t);
  const map: Record<EventType, () => string> = {
    SESSION_STARTED: () => "会话开始",
    QUESTION_ASKED: () => `问诊提问：“${cut(str("message"))}”`,
    FACT_REVEALED: () => "采集到病史信息",
    TUTOR_INTERVENED: () => `导师介入（L${num("level") ?? "?"}）`,
    TUTOR_ACK: () => "查看导师提示",
    EXAM_PREP_DONE: () => "完成查体前准备",
    EXAM_PERFORMED: () => (p.blocked === true ? `查体被阻断：${str("name")}` : `执行查体：${str("name")}`),
    EXAM_CLOSING_DONE: () => "查体结束整理",
    ORDER_PLACED: () => `开立检查：${str("name")}`,
    RESULT_RELEASED: () => `结果回报：${str("name")}${p.second === true ? "（二次）" : ""}`,
    RESULT_VIEWED: () => `判读结果：${str("name")}`,
    DIAGNOSIS_SUBMITTED: () => `提交诊断：${str("primary")}`,
    TREATMENT_ORDERED: () => `执行治疗：${str("name")}${p.contraindicated === true ? "（禁忌）" : ""}`,
    COMMUNICATION_COMPLETED: () => `完成沟通：${str("title")}`,
    NOTE_SAVED: () => "保存病历",
    SAFETY_EVENT_RAISED: () => `安全事件：${str("title")}`,
    STATE_TRANSITIONED: () => `病情变化：${str("fromTitle") || str("from")} → ${str("toTitle") || str("to")}`,
    SESSION_COMPLETED: () => `会话完成（总分 ${num("finalScore") ?? "?"}）`,
    STAGE_ADVANCED: () => `进入环节：${str("to")}`,
    REPORT_SUBMITTED: () => `提交报告：${str("type")}（${num("score") ?? "?"} 分）`,
    SESSION_PAUSED: () => `会话暂停${str("by") ? `（${str("by")}）` : ""}`,
    SESSION_RESUMED: () => "会话恢复",
    EVIDENCE_MARKED: () => "标记了问诊证据",
    COMM_PROMPT_PUSHED: () => "患者/家属主动追问（沟通告知引导）",
  };
  return map[e.type]?.() ?? e.type;
}

/** 事件 ID → 可读证据描述（复盘报告证据链展示用，口径略详于 describeEvent） */
export function buildEvidenceIndex(s: Session): Record<string, { label: string; simMinute: number }> {
  const idx: Record<string, { label: string; simMinute: number }> = {};
  for (const e of s.events) {
    const p = e.payload as Record<string, unknown>;
    let label: string;
    switch (e.type) {
      case "QUESTION_ASKED": label = `问诊（${p.actor === "family" ? "家属" : "患者"}）：${String(p.message ?? "").slice(0, 24)}`; break;
      case "FACT_REVEALED": label = `病史要点揭示（${String(p.topicId ?? "")}）`; break;
      case "EXAM_PERFORMED": label = `查体：${String(p.name ?? p.examId ?? "")}`; break;
      case "ORDER_PLACED": label = `开立检查：${String(p.name ?? p.orderId ?? "")}`; break;
      case "RESULT_VIEWED": label = `判读结果：${String(p.name ?? p.orderId ?? "")}`; break;
      case "RESULT_RELEASED": label = `结果回报：${String(p.name ?? p.orderId ?? "")}`; break;
      case "DIAGNOSIS_SUBMITTED": label = `提交诊断：${String(p.primary ?? "")}（第 ${String(p.version ?? 1)} 版）`; break;
      case "TREATMENT_ORDERED": label = `治疗：${String(p.name ?? p.treatmentId ?? "")}`; break;
      case "COMMUNICATION_COMPLETED": label = `沟通告知：${String(p.title ?? p.scenarioId ?? "")}`; break;
      case "REPORT_SUBMITTED": label = `提交环节报告（${String(p.type ?? "")}，${String(p.score ?? "")} 分）`; break;
      case "STAGE_ADVANCED": label = `环节推进至 ${String(p.to ?? "")}`; break;
      case "SAFETY_EVENT_RAISED": label = `安全事件：${String(p.title ?? p.code ?? "")}`; break;
      case "STATE_TRANSITIONED": label = `病情演化：${String(p.fromTitle ?? p.from ?? "")} → ${String(p.to ?? "")}`; break;
      default: label = e.type;
    }
    idx[e.id] = { label, simMinute: e.simMinute };
  }
  return idx;
}
