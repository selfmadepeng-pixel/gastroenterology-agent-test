import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { createLLMClient, LLM_MODEL } from "@/lib/server/llm";
import { getStore } from "@/lib/server/store";

export const runtime = "nodejs";

const TUTOR_SYSTEM = `你是《消化病学》课程的 AI 助教，面向临床医学本科生讲解课程知识图谱中的知识点，并支持围绕知识点的连续追问。
要求：
1. 首轮讲解：先用一句话给出核心定义，再讲清机制与临床要点（可分 2-4 条），结合一个简短的临床情境，最后给一个便于记忆的提示；
2. 后续追问：结合对话上下文直接作答，可回答与本课程相关的任何医学问题（机制、鉴别诊断、检查解读、治疗原则等），不必重复首轮结构；
3. 全文简体中文，单次回答 250 字以内，层次清晰，不使用 Markdown 标题符号，可用「」与序号；
4. 仅作教学讲解，不构成诊疗建议；若问题超出医学课程范围，礼貌引导回课程知识。`;

interface ChatMessage { role: "user" | "assistant"; content: string }

// POST /api/knowledge/ask — 知识点 AI 讲解/追问（SSE 流式，学生/教师均可用）
export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  const encoder = new TextEncoder();
  const send = (c: ReadableStreamDefaultController<Uint8Array>, event: string, data: unknown) => {
    c.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  };
  const respond = (build: (c: ReadableStreamDefaultController<Uint8Array>) => void | Promise<void>) =>
    new Response(
      new ReadableStream<Uint8Array>({ async start(c) { try { await build(c); } finally { c.close(); } } }),
      {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "X-Accel-Buffering": "no",
        },
      },
    );

  if (!user) {
    return respond((c) => send(c, "error", { error: "未登录" }));
  }
  const body = (await request.json().catch(() => null)) as {
    question?: string;
    nodeCode?: string;
    messages?: { role?: string; content?: string }[];
  } | null;
  const citedNode = typeof body?.nodeCode === "string" && body.nodeCode.trim() ? body.nodeCode.trim() : null;

  // 多轮对话：messages 数组（末条须为 user）；兼容单 question 入参
  let history: ChatMessage[] = [];
  if (Array.isArray(body?.messages)) {
    history = body.messages
      .filter((m): m is { role: string; content: string } =>
        !!m && typeof m.content === "string" && (m.role === "user" || m.role === "assistant"))
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content.trim().slice(0, 1000) }))
      .filter((m) => m.content.length > 0)
      .slice(-12);
  } else if (typeof body?.question === "string" && body.question.trim()) {
    history = [{ role: "user", content: body.question.trim().slice(0, 1000) }];
  }
  if (history.length === 0 || history[history.length - 1].role !== "user") {
    return respond((c) => send(c, "error", { error: "问题不能为空" }));
  }

  return respond(async (c) => {
    let full = "";
    try {
      const client = createLLMClient(request);
      const stream = client.stream(
        [
          { role: "system", content: TUTOR_SYSTEM },
          ...history,
        ],
        { model: LLM_MODEL },
      );
      for await (const chunk of stream) {
        if (chunk.content) {
          const text = chunk.content.toString();
          full += text;
          send(c, "delta", { text });
        }
      }
    } catch (llmErr) {
      // 降级为静态讲解提示
      console.error(`[knowledge/ask] LLM stream failed, fallback to static text. model=${LLM_MODEL} err=${llmErr instanceof Error ? llmErr.message : String(llmErr)}`);
    }
    if (!full.trim()) {
      send(c, "delta", {
        text: "AI 助教暂时不可用。建议先阅读该知识点的课程讲义，并围绕「定义 — 机制 — 临床表现 — 处理原则」四个层次自行梳理；稍后可再次发送问题重试。",
      });
    }
    // AI 讲解为教学辅助：附带引用知识节点与知识包版本，不自动成为权威答案
    send(c, "done", {
      knowledgeReleaseId: getStore().knowledgeRelease.id,
      citedNodes: citedNode ? [citedNode] : [],
    });
  });
}
