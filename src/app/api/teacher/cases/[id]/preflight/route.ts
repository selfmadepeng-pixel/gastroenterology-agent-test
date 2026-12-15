import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import { runPreflight } from "@/lib/server/preflight";

// GET /api/teacher/cases/:id/preflight?versionId=
// 发布前完整预检报告（八大类 / 三级结果 / 问题六要素 / 七条发布阻断规则判定）。
// versionId 可选：传入时冲突类检查仅针对该版本（与常规发布/冲突确认流同口径）。
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const store = getStore();
  const c = store.caseTemplates.find((x) => x.id === id);
  if (!c) return NextResponse.json({ error: "病例不存在" }, { status: 404 });

  const versionId = request.nextUrl.searchParams.get("versionId") ?? undefined;
  if (versionId && !c.versions.some((v) => v.id === versionId)) {
    return NextResponse.json({ error: "版本不存在" }, { status: 404 });
  }

  return NextResponse.json({ report: runPreflight(c, versionId) });
}
