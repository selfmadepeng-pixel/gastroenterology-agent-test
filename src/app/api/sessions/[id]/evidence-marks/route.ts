import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { appendEvent } from "@/lib/domain/engine";
import { buildSnapshot } from "@/lib/server/session-service";

// POST：学生把一条患者/家属对话标记为证据（写入事件流，证据板实时可见）
// body: { messageId, excerpt? }
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束" }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { messageId?: string; excerpt?: string } | null;
  const messageId = body?.messageId?.trim();
  if (!messageId) return NextResponse.json({ error: "缺少 messageId" }, { status: 400 });

  const msg = s.dialogue.find((m) => m.id === messageId);
  if (!msg) return NextResponse.json({ error: "对话消息不存在" }, { status: 404 });
  if (msg.role !== "patient" && msg.role !== "family") {
    return NextResponse.json({ error: "仅患者/家属的陈述可标记为证据" }, { status: 400 });
  }

  // 幂等：同一条消息只允许标记一次
  const dup = s.events.some((ev) => {
    if (ev.type !== "EVIDENCE_MARKED") return false;
    const p = ev.payload as Record<string, unknown>;
    return p.messageId === messageId;
  });
  if (dup) return NextResponse.json({ error: "该条陈述已标记过", marked: true }, { status: 409 });

  const excerpt = (body?.excerpt?.trim() || msg.content).slice(0, 120);
  appendEvent(s, "EVIDENCE_MARKED", {
    messageId,
    excerpt,
    actor: msg.role,
  });

  return NextResponse.json({ marked: true, snapshot: buildSnapshot(s) });
}
