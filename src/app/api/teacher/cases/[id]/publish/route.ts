import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore, pushVersionEvent } from "@/lib/server/store";
import { buildPublishChecks } from "@/lib/server/case-publish";

// POST：发布病例版本（草稿/已校验 → 已发布）；未确认冲突的版本一律阻断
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
    return NextResponse.json({ error: "该版本已发布" }, { status: 409 });
  }
  if (v.status === "archived") {
    return NextResponse.json({ error: "已归档版本不可发布" }, { status: 409 });
  }

  const unresolved = v.conflicts.filter((x) => !x.resolution);
  if (unresolved.length > 0) {
    return NextResponse.json(
      { error: `存在 ${unresolved.length} 项未确认的数据冲突，请先逐项确认 canonical 值`, conflictIds: unresolved.map((x) => x.id) },
      { status: 409 },
    );
  }

  const checks = buildPublishChecks(c, v.id);
  const failed = checks.filter((x) => !x.passed);
  if (failed.length > 0) {
    return NextResponse.json({ error: "发布前检查未通过", failedChecks: failed }, { status: 409 });
  }

  v.status = "published";
  v.publishedAt = new Date().toISOString();
  pushVersionEvent(v, "publish", user.name, `发布检查 ${checks.length} 项全部通过`);
  return NextResponse.json({ published: true, version: v, checks });
}
