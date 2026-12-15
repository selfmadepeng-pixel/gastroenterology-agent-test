import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore, pushVersionEvent } from "@/lib/server/store";
import { buildPublishChecks } from "@/lib/server/case-publish";
import { isCasePlayable } from "@/lib/domain/case-data";

// GET：病例详情 + 发布前检查（冲突/资料完整性/状态机/量表/泄题/红线）
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const store = getStore();
  const c = store.caseTemplates.find((x) => x.id === id);
  if (!c) return NextResponse.json({ error: "病例不存在" }, { status: 404 });

  return NextResponse.json({ case: c, playable: isCasePlayable(c), publishChecks: buildPublishChecks(c) });
}

// PATCH：编辑病例资料（标题/疾病/难度/摘要/患者设定），留痕到指定可编辑版本
// 仅当病例存在可编辑版本（draft/blocked/validated）时允许；已发布内容需复制新版本再改
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as {
    title?: string; disease?: string; difficulty?: number; summary?: string;
    identity?: { name?: string; sex?: "男" | "女"; age?: number; occupation?: string; chiefComplaint?: string };
  } | null;
  if (!body || Object.keys(body).length === 0) {
    return NextResponse.json({ error: "缺少待更新字段" }, { status: 400 });
  }
  const store = getStore();
  const c = store.caseTemplates.find((x) => x.id === id);
  if (!c) return NextResponse.json({ error: "病例不存在" }, { status: 404 });

  const editable = [...c.versions].reverse().find((v) => v.status === "draft" || v.status === "blocked" || v.status === "validated");
  if (!editable) {
    return NextResponse.json({ error: "当前无可编辑版本（均已发布/归档），请先复制出新草稿版本再修改" }, { status: 409 });
  }

  const changed: string[] = [];
  if (typeof body.title === "string" && body.title.trim() && body.title !== c.title) { c.title = body.title.trim(); changed.push("病例名称"); }
  if (typeof body.disease === "string" && body.disease.trim() && body.disease !== c.disease) { c.disease = body.disease.trim(); changed.push("疾病类目"); }
  if (typeof body.difficulty === "number" && body.difficulty >= 1 && body.difficulty <= 5 && body.difficulty !== c.difficulty) {
    c.difficulty = body.difficulty as typeof c.difficulty; changed.push("难度");
  }
  if (typeof body.summary === "string" && body.summary !== c.summary) { c.summary = body.summary.trim(); changed.push("病例摘要"); }
  if (body.identity) {
    const pi = body.identity;
    if (typeof pi.name === "string" && pi.name.trim() && pi.name !== c.identity.name) { c.identity.name = pi.name.trim(); changed.push("患者姓名"); }
    if ((pi.sex === "男" || pi.sex === "女") && pi.sex !== c.identity.sex) { c.identity.sex = pi.sex; changed.push("性别"); }
    if (typeof pi.age === "number" && pi.age > 0 && pi.age < 130 && pi.age !== c.identity.age) { c.identity.age = pi.age; changed.push("年龄"); }
    if (typeof pi.occupation === "string" && pi.occupation !== c.identity.occupation) { c.identity.occupation = pi.occupation.trim(); changed.push("职业"); }
    if (typeof pi.chiefComplaint === "string" && pi.chiefComplaint !== c.identity.chiefComplaint) { c.identity.chiefComplaint = pi.chiefComplaint.trim(); changed.push("主诉"); }
  }
  if (changed.length === 0) {
    return NextResponse.json({ updated: false, message: "无有效变更" });
  }
  pushVersionEvent(editable, "edit", user.name, `更新：${changed.join("、")}`);
  return NextResponse.json({ updated: true, changed, versionId: editable.id, case: c });
}
