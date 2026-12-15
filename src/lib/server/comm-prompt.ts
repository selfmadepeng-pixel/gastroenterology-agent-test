// ============================================================
// 沟通情境引导（确定性文案，不经 LLM）：在关键诊疗节点由患者/家属主动发问，
// 引导学生完成对应的医患告知场景。引导只"给时机"，不给答案——告知内容仍由学生书写。
// 同一 triggerKey 幂等（只推一次）；prompt 经快照白名单下发，
// 前端按 nonce 变化自动打开告知面板并高亮建议场景。
// ============================================================
import { appendEvent, newId } from "../domain/engine";
import { getSimProfile } from "../domain/sim-profiles";
import type { Session } from "../domain/types";

export interface CommPromptMessage {
  role: "patient" | "family" | "system";
  content: string;
}

/** 沟通情境的家属口吻文案参数：通用病例取档案 comm（如"我老公"/"内镜取石引流手术"），AOSC 深度病例回退默认口径 */
export function commVoiceFor(caseId: string): { kin: string; procedure: string } {
  const comm = getSimProfile(caseId)?.comm;
  return { kin: comm?.kin ?? "我妈", procedure: comm?.procedure ?? "胆道引流手术" };
}

/** 告知场景白名单过滤：档案 comm.scenarioIds 存在时，白名单外场景不触发引导、不下发面板（如食管癌删除危重/ERCP/术后引流） */
export function commScenariosAllowed(caseId: string, scenarioIds: string[]): string[] {
  const allow = getSimProfile(caseId)?.comm?.scenarioIds;
  return allow ? scenarioIds.filter((id) => allow.includes(id)) : scenarioIds;
}

/** 带白名单的场景化引导：按 {id,role,content} 配对过滤后再推送；相同文案去重（同批多场景共用一句追问时只产生一条气泡）；全部过滤完则跳过 */
export function pushCommPromptForAllowed(
  s: Session,
  triggerKey: string,
  pairs: { id: string; role: "patient" | "family"; content: string }[],
): void {
  const allowed = pairs.filter((p) => commScenariosAllowed(s.caseId, [p.id]).length > 0);
  if (allowed.length === 0) return;
  const messages = allowed
    .map((p) => ({ role: p.role, content: p.content }))
    .filter((m, i, arr) => m.content.length > 0 && arr.findIndex((x) => x.content === m.content) === i);
  pushCommPrompt(s, triggerKey, allowed.map((p) => p.id), messages);
}

/** 推送沟通告知引导：对话流注入患者/家属发问 + 快照 commPrompt 指向建议场景。已推过返回 false。 */
export function pushCommPrompt(
  s: Session,
  triggerKey: string,
  scenarioIds: string[],
  messages: CommPromptMessage[],
): boolean {
  s.commPromptsGiven = s.commPromptsGiven ?? [];
  if (s.commPromptsGiven.includes(triggerKey)) return false;
  s.commPromptsGiven.push(triggerKey);
  for (const m of messages) {
    s.dialogue.push({ id: newId("msg"), role: m.role, content: m.content, at: s.simMinute });
  }
  s.commPrompt = { nonce: (s.commPrompt?.nonce ?? 0) + 1, scenarioIds, at: s.simMinute };
  appendEvent(s, "COMM_PROMPT_PUSHED", { triggerKey, scenarioIds });
  return true;
}
