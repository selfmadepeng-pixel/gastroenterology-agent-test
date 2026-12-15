import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore, pushVersionEvent } from "@/lib/server/store";

// POST：归档版本（仅草稿/已校验/发布阻断可归档；已发布版本不可归档）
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
  if (v.status === "published") {
    return NextResponse.json({ error: "已发布版本不可归档（学生会话正在使用）" }, { status: 409 });
  }
  if (v.status === "archived") {
    return NextResponse.json({ error: "该版本已归档" }, { status: 409 });
  }
  v.status = "archived";
  pushVersionEvent(v, "archive", user.name);
  return NextResponse.json({ archived: true, version: v });
}
