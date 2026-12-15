import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore, pushVersionEvent } from "@/lib/server/store";

// POST：恢复已归档版本（archived → draft，可重新编辑与发布）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { versionId?: string } | null;
  if (!body?.versionId) {
    return NextResponse.json({ error: "缺少 versionId" }, { status: 400 });
  }
  const store = getStore();
  const c = store.caseTemplates.find((x) => x.id === id);
  if (!c) return NextResponse.json({ error: "病例不存在" }, { status: 404 });
  const v = c.versions.find((x) => x.id === body.versionId);
  if (!v) return NextResponse.json({ error: "版本不存在" }, { status: 404 });
  if (v.status !== "archived") {
    return NextResponse.json({ error: "仅已归档版本可恢复" }, { status: 409 });
  }
  v.status = "draft";
  pushVersionEvent(v, "restore", user.name, "从归档恢复为草稿");
  return NextResponse.json({ restored: true, version: v });
}
