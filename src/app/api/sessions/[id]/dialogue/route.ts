import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { advanceTime, appendEvent, newId } from "@/lib/domain/engine";
import { buildPatientMessages, createLLMClient, fallbackReply, LLM_MODEL } from "@/lib/server/llm";
import { getSimProfile } from "@/lib/domain/sim-profiles";
import { extractTopics, postActionPipeline } from "@/lib/server/session-service";

export const runtime = "nodejs";

// POST /api/sessions/:id/dialogue — 患者/家属对话（SSE 流式）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  const { id } = await params;
  const s = getSession(id);
  const body = (await request.json().catch(() => null)) as { actor?: string; message?: string; viaQuick?: boolean } | null;

  const encoder = new TextEncoder();
  const send = (controller: ReadableStreamDefaultController<Uint8Array>, event: string, data: unknown) => {
    controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  };

  if (!user) {
    return sse401();
  }
  if (!s || s.studentId !== user.id) {
    const stream = new ReadableStream<Uint8Array>({
      start(c) { send(c, "error", { error: "会话不存在或无权访问" }); c.close(); },
    });
    return sseResponse(stream);
  }
  if (s.status !== "active") {
    const stream = new ReadableStream<Uint8Array>({
      start(c) { send(c, "error", { error: "会话已结束" }); c.close(); },
    });
    return sseResponse(stream);
  }
  const actor = body?.actor === "family" ? "family" : "patient";
  const message = (body?.message ?? "").trim().slice(0, 500);
  const viaQuick = body?.viaQuick === true;
  if (!message) {
    const stream = new ReadableStream<Uint8Array>({
      start(c) { send(c, "error", { error: "消息不能为空" }); c.close(); },
    });
    return sseResponse(stream);
  }

  // 1. 时间推进（问诊每轮约 3 虚拟分钟）+ 结果释放
  const adv = advanceTime(s, 3);

  // 2. 语义抽取（确定性关键词命中话题，按病例档案）
  const topicsHit = extractTopics(message, s.caseId);
  const newTopics = topicsHit.filter((t) => !s.askedTopics.includes(t));
  for (const t of topicsHit) {
    s.topicAskCounts[t] = (s.topicAskCounts[t] ?? 0) + 1;
  }
  s.askedTopics.push(...newTopics);
  // 快捷提问覆盖的话题记入 quickTopics（低权重口径）；
  // 学生自由输入再次覆盖同一话题时移除该标记（升级为自由问诊覆盖）
  s.quickTopics = s.quickTopics ?? [];
  if (viaQuick) {
    for (const t of topicsHit) if (!s.quickTopics.includes(t)) s.quickTopics.push(t);
  } else if (s.quickTopics.length > 0) {
    s.quickTopics = s.quickTopics.filter((t) => !topicsHit.includes(t));
  }
  appendEvent(s, "QUESTION_ASKED", { actor, message, topicsHit, newTopics, viaQuick });
  for (const t of newTopics) {
    appendEvent(s, "FACT_REVEALED", { topicId: t, actor });
  }

  // 3. 记录学生消息
  s.dialogue.push({ id: newId("msg"), role: "student", content: message, at: s.simMinute, topicsHit });

  // 4. 组装上下文并流式生成角色回复
  const session = s;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        // 乳酸门禁与 buildSnapshot 同口径：通用病例同样需先回报血气（blood_gas/lactate_gas）或病情进展才可见
        const lactateOrder = session.orders.find((o) => o.orderId === "lactate_gas" || o.orderId === "blood_gas");
        const lactateKnown = getSimProfile(session.caseId)
          ? ((lactateOrder?.released ?? false) || session.condition !== "baseline")
          : ((lactateOrder?.released ?? false) || session.simMinute >= 180);
        send(controller, "meta", {
          topicsHit, newTopics,
          released: adv.released, deteriorated: adv.deteriorated,
          simMinute: session.simMinute,
          vitals: lactateKnown ? session.vitals : { ...session.vitals, lactate: null },
          condition: session.condition,
          state: session.currentState,
        });

        const client = createLLMClient(request);
        let full = "";
        let usedFallback = false;
        try {
          const llmStream = client.stream(buildPatientMessages(session, message, actor), { model: LLM_MODEL });
          for await (const chunk of llmStream) {
            if (chunk.content) {
              const text = chunk.content.toString();
              full += text;
              send(controller, "delta", { text });
            }
          }
        } catch (llmErr) {
          usedFallback = true;
          console.error(`[dialogue] LLM stream failed, fallback to template. session=${session.id} model=${LLM_MODEL} err=${llmErr instanceof Error ? llmErr.message : String(llmErr)}`);
        }
        if (!full.trim()) {
          usedFallback = true;
          full = fallbackReply(actor, message, session);
          send(controller, "delta", { text: full });
        }

        // 5. 记录角色回复
        session.dialogue.push({ id: newId("msg"), role: actor, content: full, at: session.simMinute });

        // 6. 导师触发检查（可能在回复后介入）
        const { snapshot, tutor } = await postActionPipeline(request, session, {
          advanceMin: 0, keyAction: newTopics.length > 0,
        });
        send(controller, "done", {
          reply: full, source: usedFallback ? "template" : "ai",
          tutor, snapshot,
        });
        controller.close();
      } catch (err) {
        send(controller, "error", { error: err instanceof Error ? err.message : "对话服务异常" });
        controller.close();
      }
    },
  });
  return sseResponse(stream);
}

function sseResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Transfer-Encoding": "chunked",
      "X-Accel-Buffering": "no",
    },
  });
}

function sse401(): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ error: "未登录或非学生账号" })}\n\n`));
      c.close();
    },
  });
  return sseResponse(stream);
}
