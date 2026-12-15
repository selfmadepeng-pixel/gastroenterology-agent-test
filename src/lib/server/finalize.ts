// ============================================================
// 会话完结与评分（complete 路由与五环节终局共用）
// ============================================================
import type { NextRequest } from "next/server";
import { appendEvent, scoreSession } from "../domain/engine";
import type { ScoreSummary, Session } from "../domain/types";
import { buildCoachMessages, createLLMClient, fallbackCoachFeedback, invokeWithFallback } from "./llm";

export async function finalizeSession(request: NextRequest, s: Session): Promise<ScoreSummary> {
  // 已完成且评分为 v2.0 结构（dimensions）时直接复用；旧结构（moduleView 口径）自动重评分迁移
  if (s.status === "completed" && s.score) {
    const hasDims = Array.isArray((s.score as { dimensions?: unknown }).dimensions);
    if (hasDims) return s.score;
  }

  const summary = scoreSession(s);
  s.safety = summary.safetyEvents;
  for (const se of summary.safetyEvents) {
    appendEvent(s, "SAFETY_EVENT_RAISED", {
      code: se.code, title: se.title, capScore: se.capScore, zeroItemCodes: se.zeroItemCodes,
    });
  }

  // 复盘教练反馈（LLM 润色，不改分）
  const payload = JSON.stringify({
    finalScore: summary.finalScore,
    capScore: summary.capScore,
    safety: summary.safetyEvents.map((e) => e.title),
    omissions: summary.processMetrics.keyOmissions,
    simMinutes: summary.processMetrics.simMinutes,
    dimensions: summary.dimensions.map((d) => `${d.title} ${d.score}/100（原始 ${d.raw}/${d.rawMax}）`),
    items: summary.dimensions.flatMap((d) =>
      d.items.map((i) => `[${d.title}] ${i.code} ${i.title}: ${i.finalScore}/${i.maxPoints}（${i.rationale}）`),
    ),
    autonomy: summary.autonomy,
  });
  const client = createLLMClient(request);
  const { text: feedback } = await invokeWithFallback(
    client,
    buildCoachMessages(payload),
    () => fallbackCoachFeedback({
      finalScore: summary.finalScore,
      dimensions: summary.dimensions.map((d) => ({ title: d.title, score: d.score })),
      safety: summary.safetyEvents.map((e) => e.title),
      omissions: summary.processMetrics.keyOmissions, simMinutes: summary.processMetrics.simMinutes,
    }),
  );

  s.status = "completed";
  s.completedAt = new Date().toISOString();
  const score: ScoreSummary = { ...summary, feedback, completedAt: s.completedAt };
  s.score = score;
  appendEvent(s, "SESSION_COMPLETED", { finalScore: score.finalScore, capScore: score.capScore });
  return score;
}
