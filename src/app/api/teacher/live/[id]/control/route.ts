import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { finalizeSession } from "@/lib/server/finalize";
import { appendEvent } from "@/lib/domain/engine";

// POST：教师会话控制（pause 暂停 / resume 恢复 / end 结束并评分）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s) return NextResponse.json({ error: "会话不存在" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { action?: string } | null;
  const action = body?.action;

  if (action === "pause") {
    if (s.status !== "active") return NextResponse.json({ error: "仅进行中的会话可暂停" }, { status: 409 });
    s.status = "paused";
    s.pausedBy = user.name;
    s.pausedAt = new Date().toISOString();
    appendEvent(s, "SESSION_PAUSED", { by: user.name }, user.name);
    return NextResponse.json({ ok: true, status: s.status });
  }
  if (action === "resume") {
    if (s.status !== "paused") return NextResponse.json({ error: "仅暂停中的会话可恢复" }, { status: 409 });
    s.status = "active";
    s.pausedBy = undefined;
    s.pausedAt = undefined;
    appendEvent(s, "SESSION_RESUMED", { by: user.name }, user.name);
    return NextResponse.json({ ok: true, status: s.status });
  }
  if (action === "end") {
    if (s.status === "completed") return NextResponse.json({ error: "会话已结束" }, { status: 409 });
    appendEvent(s, "SESSION_PAUSED", { by: user.name, reason: "teacher_end" }, user.name);
    const score = await finalizeSession(request, s);
    return NextResponse.json({ ok: true, status: s.status, finalScore: score.finalScore });
  }
  return NextResponse.json({ error: "action 必须为 pause/resume/end" }, { status: 400 });
}
