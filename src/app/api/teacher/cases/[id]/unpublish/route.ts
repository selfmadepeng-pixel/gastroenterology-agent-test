import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore, pushVersionEvent } from "@/lib/server/store";

// POST：撤回已发布版本（published → validated，学生端立即不可见；进行中的会话不受影响，仍锁定原版本）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { versionId?: string; reason?: string } | null;
  if (!body?.versionId) {
    return NextResponse.json({ error: "缺少 versionId" }, { status: 400 });
  }
  const store = getStore();
  const c = store.caseTemplates.find((x) => x.id === id);
  if (!c) return NextResponse.json({ error: "病例不存在" }, { status: 404 });
  const v = c.versions.find((x) => x.id === body.versionId);
  if (!v) return NextResponse.json({ error: "版本不存在" }, { status: 404 });
  if (v.status !== "published") {
    return NextResponse.json({ error: "仅已发布版本可撤回" }, { status: 409 });
  }
  v.status = "validated";
  pushVersionEvent(v, "unpublish", user.name, body.reason?.trim() || "撤回发布，学生端不再可见");
  return NextResponse.json({ unpublished: true, version: v });
}
