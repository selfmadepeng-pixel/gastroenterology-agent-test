import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { buildSnapshot } from "@/lib/server/session-service";

// GET：恢复会话（快照 + last_event_seq；鉴权本人）
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s) return NextResponse.json({ error: "会话不存在" }, { status: 404 });
  if (user.role === "student" && s.studentId !== user.id) {
    return NextResponse.json({ error: "无权访问该会话" }, { status: 403 });
  }
  const snapshot = buildSnapshot(s);
  return NextResponse.json({
    snapshot: user.role === "student" ? snapshot : { ...snapshot, score: s.score ?? null },
  });
}
