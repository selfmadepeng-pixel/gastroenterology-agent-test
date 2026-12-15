import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { appendEvent } from "@/lib/domain/engine";

// POST：学生标记导师提示"已查看/已采纳"（写入事件流，供教师端追溯）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { tutorId?: string; action?: string } | null;
  if (!body?.tutorId || (body.action !== "view" && body.action !== "adopt")) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }
  const t = s.tutor.find((x) => x.id === body.tutorId);
  if (!t) return NextResponse.json({ error: "提示不存在" }, { status: 404 });

  if (body.action === "view") {
    if (t.viewedAt === undefined) t.viewedAt = s.simMinute;
  } else {
    if (t.adoptedAt === undefined) t.adoptedAt = s.simMinute;
    if (t.viewedAt === undefined) t.viewedAt = s.simMinute;
  }
  appendEvent(s, "TUTOR_ACK", { tutorId: t.id, level: t.level, action: body.action });
  return NextResponse.json({ ok: true, viewedAt: t.viewedAt ?? null, adoptedAt: t.adoptedAt ?? null });
}
