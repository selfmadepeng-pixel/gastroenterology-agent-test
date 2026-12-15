import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { ORDER_CATALOG } from "@/lib/domain/case-data";
import { getSimProfile } from "@/lib/domain/sim-profiles";
import { advanceTime, appendEvent } from "@/lib/domain/engine";
import { stageGateError } from "@/lib/domain/reports";
import { postActionPipeline } from "@/lib/server/session-service";

// GET：返回检查目录（学生可见：名称+说明，不释放优先级标签细节中的答案性内容）
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在" }, { status: 404 });
  const catalog = getSimProfile(s.caseId)?.orders ?? ORDER_CATALOG;
  return NextResponse.json({
    catalog: catalog.map((o) => ({
      id: o.id, name: o.name, placed: s.orders.some((p) => p.orderId === o.id),
      etaMin: o.releaseAfterMin, // 预计回报时长是公开信息
    })),
  });
}

// POST：开立检查（记录目的/优先级评价由规则引擎给出；等待可累积延误）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束" }, { status: 400 });
  const gate = stageGateError(s, "orders");
  if (gate) return NextResponse.json({ error: gate }, { status: 409 });

  const body = (await request.json().catch(() => null)) as { orderId?: string; purpose?: string } | null;
  const orderCatalog = getSimProfile(s.caseId)?.orders ?? ORDER_CATALOG;
  const def = orderCatalog.find((o) => o.id === body?.orderId);
  if (!def) return NextResponse.json({ error: "检查项目不存在" }, { status: 400 });
  if (s.orders.some((o) => o.orderId === def.id)) {
    return NextResponse.json({ error: "该检查已开立" }, { status: 400 });
  }
  const purpose = (body?.purpose ?? "").trim();

  advanceTime(s, def.costMin);
  s.orders.push({
    orderId: def.id, placedAt: s.simMinute, priority: def.priority,
    released: false, viewed: false,
  });
  appendEvent(s, "ORDER_PLACED", { orderId: def.id, name: def.name, purpose, priority: def.priority });

  // 模拟环境：结果立即回报（不强制学生等待真实回报时长）。
  // 注意：仅推进"开单耗时"costMin，不再按 releaseAfterMin 虚增虚拟时间——
  // 逐项累加的回报时长会把 simMinute 冲过休克 onset（180min），导致导师"延误治疗/休克未复苏"
  // 提示在检查环节（学生尚无法提交诊断/治疗）必然误报。etaMin 保留为临床参考信息。
  const order = s.orders[s.orders.length - 1];
  order.released = true;
  order.releasedAt = s.simMinute;
  appendEvent(s, "RESULT_RELEASED", { orderId: def.id, name: def.name });

  const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
  return NextResponse.json({
    placed: true, orderId: def.id, name: def.name, etaMin: def.releaseAfterMin,
    priorityFeedback: def.priority, tutor, snapshot,
  });
}
