import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore, pushVersionEvent } from "@/lib/server/store";
import { buildPublishChecks } from "@/lib/server/case-publish";

// POST：确认冲突 canonical 值 → 全部确认后跑发布检查，通过才发布（动作留痕）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { versionId?: string; conflictId?: string; resolution?: string } | null;
  if (!body?.versionId || !body.conflictId || !body.resolution) {
    return NextResponse.json({ error: "缺少 versionId / conflictId / resolution" }, { status: 400 });
  }

  const store = getStore();
  const c = store.caseTemplates.find((x) => x.id === id);
  if (!c) return NextResponse.json({ error: "病例不存在" }, { status: 404 });
  const v = c.versions.find((x) => x.id === body.versionId);
  if (!v) return NextResponse.json({ error: "版本不存在" }, { status: 404 });
  const conflict = v.conflicts.find((x) => x.id === body.conflictId);
  if (!conflict) return NextResponse.json({ error: "冲突不存在" }, { status: 404 });

  conflict.resolution = body.resolution;
  conflict.resolvedBy = user.name;
  conflict.resolvedAt = new Date().toISOString();
  pushVersionEvent(v, "resolve_conflict", user.name, `${conflict.title} → ${body.resolution}`);

  let published = false;
  let failedChecks: ReturnType<typeof buildPublishChecks> | undefined;
  if (v.conflicts.every((x) => x.resolution)) {
    // 门禁对齐常规发布流：冲突清零后必须通过同样的发布前检查
    const checks = buildPublishChecks(c, v.id);
    const failed = checks.filter((x) => !x.passed);
    if (failed.length > 0) {
      v.status = "validated";
      failedChecks = failed;
    } else {
      v.status = "published";
      v.publishedAt = new Date().toISOString();
      pushVersionEvent(v, "publish", user.name, "冲突全部确认，发布检查通过后自动发布");
      published = true;
    }
  }
  return NextResponse.json({ resolved: true, published, version: v, failedChecks });
}
