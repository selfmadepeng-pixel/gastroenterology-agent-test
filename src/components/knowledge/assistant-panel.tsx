"use client";

// ============================================================
// 嵌入式知识 AI 助教（替代原弹窗抽屉 KnowledgeAskPanel）
// - 作为页面布局的一部分常驻（右栏/侧栏），非浮层、非模态
// - 空态：显示引导与示例问题，可直接自由提问课程相关医学问题
// - 点击知识点（topic 变化）→ 自动开启新对话并发起首轮讲解
// - SSE 流式打字机渲染，支持连续追问，done 事件携带引用溯源
// ============================================================
import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, GraduationCap, Loader2, SendHorizonal, Sparkles } from "lucide-react";
import { authHeaders } from "@/lib/client/api";
import { cn } from "@/lib/utils";

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
}

export interface AssistantTopic {
  /** 首轮自动发送的讲解提问 */
  question: string;
  /** 讲解主题（知识点路径或标题，展示用） */
  title: string;
  /** 引用知识节点编码（随请求上报，用于答案溯源） */
  nodeCode?: string;
}

/** 空态示例问题（课程相关，点击即问） */
const EXAMPLE_QUESTIONS = [
  "急性梗阻性化脓性胆管炎的 Reynolds 五联征是什么？",
  "Charcot 三联征和 Reynolds 五联征有什么区别？",
  "胆道感染为什么会引起休克？机制是什么？",
  "ERCP 减压引流的最佳时机是什么？",
];

export function KnowledgeAssistant({
  topic,
  className,
}: {
  /** 当前讲解主题；null 表示空态（可自由提问）。topic 引用变化即开启新对话 */
  topic: AssistantTopic | null;
  className?: string;
}) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [failed, setFailed] = useState(false);
  const [doneMeta, setDoneMeta] = useState<{ knowledgeReleaseId: string; citedNodes: string[] } | null>(null);
  const [activeTitle, setActiveTitle] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nodeCodeRef = useRef<string | undefined>(undefined);

  /** 发送一轮对话：history 为含最新 user 消息的完整对话，assistant 回复流式追加 */
  const sendToAI = useCallback(async (history: ChatMsg[]) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStreaming(true);
    setFailed(false);
    setDoneMeta(null);
    // 先占位一条空 assistant 消息，流式增量填充
    setMessages([...history, { role: "assistant", content: "" }]);
    try {
      const res = await fetch("/api/knowledge/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ messages: history, nodeCode: nodeCodeRef.current }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) throw new Error("bad response");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let streamFailed = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const events = buf.split("\n\n");
        buf = events.pop() ?? "";
        for (const ev of events) {
          const eventLine = ev.split("\n").find((l) => l.startsWith("event: "));
          const dataLine = ev.split("\n").find((l) => l.startsWith("data: "));
          if (!dataLine) continue;
          try {
            const data = JSON.parse(dataLine.slice(6)) as {
              text?: string; error?: string; knowledgeReleaseId?: string; citedNodes?: string[];
            };
            const eventName = eventLine ? eventLine.slice(7).trim() : "";
            if (eventName === "done" && data.knowledgeReleaseId) {
              setDoneMeta({ knowledgeReleaseId: data.knowledgeReleaseId, citedNodes: data.citedNodes ?? [] });
            }
            if (eventName === "delta" && data.text) {
              const text = data.text;
              setMessages((prev) => {
                const next = [...prev];
                const last = next[next.length - 1];
                if (last && last.role === "assistant") {
                  next[next.length - 1] = { role: "assistant", content: last.content + text };
                }
                return next;
              });
            } else if (eventName === "error") {
              streamFailed = true;
            }
          } catch {
            // 忽略不完整片段
          }
        }
      }
      if (streamFailed) setFailed(true);
    } catch {
      if (!ctrl.signal.aborted) setFailed(true);
    } finally {
      if (!ctrl.signal.aborted) setStreaming(false);
    }
  }, []);

  // 点击知识点：重置对话并自动发起首轮讲解
  useEffect(() => {
    if (!topic) return;
    nodeCodeRef.current = topic.nodeCode;
    setActiveTitle(topic.title);
    setInput("");
    void sendToAI([{ role: "user", content: topic.question }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic]);

  // 卸载时中断流
  useEffect(() => () => abortRef.current?.abort(), []);

  // 流式期间自动滚到底部
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function sendFollowUp(text?: string) {
    const t = (text ?? input).trim();
    if (!t || streaming) return;
    setInput("");
    void sendToAI([...messages, { role: "user", content: t }]);
  }

  function clearChat() {
    abortRef.current?.abort();
    setMessages([]);
    setInput("");
    setStreaming(false);
    setFailed(false);
    setDoneMeta(null);
    setActiveTitle(null);
    nodeCodeRef.current = undefined;
  }

  const lastIdx = messages.length - 1;
  const empty = messages.length === 0 && !streaming;

  return (
    <section
      className={cn("flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-surface", className)}
      aria-label="知识 AI 助教"
    >
      {/* 头部：身份 + 当前主题 + 清空 */}
      <header className="flex items-center gap-2.5 border-b border-border px-4 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-050">
          <GraduationCap className="h-4 w-4 text-teal-600" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text-primary">AI 助教</p>
          <p className="truncate text-[11px] leading-4 text-text-secondary">
            {activeTitle ? `正在讲解：${activeTitle}` : "课程学习助手 · 点击知识点或自由提问"}
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={clearChat}
            className="flex h-8 items-center gap-1 rounded-md px-2 text-[11px] text-text-secondary hover:bg-bg-page hover:text-text-primary"
            title="清空对话"
          >
            <Eraser className="h-3.5 w-3.5" /> 清空
          </button>
        )}
      </header>

      {/* 对话区 */}
      <div ref={bodyRef} className="thin-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {empty && (
          <div className="pt-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
              <Sparkles className="h-3.5 w-3.5 text-teal-600" /> 我可以这样帮你
            </p>
            <ul className="mt-2 space-y-1 text-[11px] leading-5 text-text-secondary">
              <li>· 点击图谱中的知识点，自动为你讲解核心内容</li>
              <li>· 围绕知识点连续追问，直到真正弄懂</li>
              <li>· 也可以直接提问课程相关的任何医学问题</li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="示例问题">
              {EXAMPLE_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendFollowUp(q)}
                  className="rounded-full border border-teal-600/25 bg-teal-050 px-2.5 py-1 text-left text-[11px] text-teal-600 transition-colors duration-150 hover:border-teal-600/50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-lg rounded-br-sm bg-navy-900 px-3 py-2 text-[13px] leading-6 text-white">
                {m.content}
              </p>
            </div>
          ) : (
            <div key={i} className="flex justify-start">
              <div className="max-w-[92%] rounded-lg rounded-bl-sm bg-bg-page px-3.5 py-2.5">
                <p className="whitespace-pre-wrap text-sm leading-7 text-text-primary">
                  {m.content}
                  {streaming && i === lastIdx && <span className="type-cursor" />}
                </p>
                {streaming && i === lastIdx && !m.content && (
                  <p className="flex items-center gap-2 text-xs text-text-secondary">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> 正在组织讲解…
                  </p>
                )}
              </div>
            </div>
          ),
        )}
        {failed && (
          <p className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning" role="alert">
            AI 助教连接失败，请重新发送问题重试。
          </p>
        )}
      </div>

      {/* 输入区 */}
      <footer className="border-t border-border px-3 pb-2.5 pt-2.5">
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendFollowUp();
              }
            }}
            rows={1}
            placeholder={streaming ? "AI 助教正在作答…" : "提问课程相关的任何医学问题…"}
            disabled={streaming}
            aria-label="向 AI 助教提问"
            className="max-h-28 min-h-[36px] flex-1 resize-none rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary outline-none transition placeholder:text-text-secondary/50 focus:border-teal-600/50 focus:ring-2 focus:ring-teal-600/15 disabled:bg-bg-page"
          />
          <button
            type="button"
            onClick={() => sendFollowUp()}
            disabled={streaming || !input.trim()}
            aria-label="发送"
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition",
              streaming || !input.trim()
                ? "cursor-not-allowed bg-bg-page text-text-secondary/40"
                : "bg-teal-600 text-white hover:bg-teal-600/90 active:translate-y-px",
            )}
          >
            <SendHorizonal className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1.5 text-[10px] leading-4 text-text-secondary/70">
          内容由 AI 生成，仅供课程学习参考，不构成诊疗建议。
          {doneMeta && (
            <span className="ml-1 font-mono">
              引用：{doneMeta.citedNodes.length > 0 ? doneMeta.citedNodes.join("、") : "—"}
            </span>
          )}
        </p>
      </footer>
    </section>
  );
}
