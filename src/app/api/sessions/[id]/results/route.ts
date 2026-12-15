import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { ORDER_CATALOG } from "@/lib/domain/case-data";
import { getSimProfile } from "@/lib/domain/sim-profiles";
import { advanceTime, appendEvent } from "@/lib/domain/engine";
import { postActionPipeline } from "@/lib/server/session-service";

// POST：查看/判读结果（viewed 标记，作为判读证据；同时推进时间领取到期结果）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { orderId?: string; waitMin?: number } | null;

  // 等待模式：主动推进时间以领取结果（等待 MRCP 等会产生延误）
  if (body?.waitMin && body.waitMin > 0) {
    const adv = advanceTime(s, Math.min(240, Math.floor(body.waitMin)));
    const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: false });
    return NextResponse.json({ waited: true, released: adv.released, deteriorated: adv.deteriorated, tutor, snapshot });
  }

  const order = s.orders.find((o) => o.orderId === body?.orderId);
  if (!order) return NextResponse.json({ error: "未开立该检查" }, { status: 400 });
  const def = (getSimProfile(s.caseId)?.orders ?? ORDER_CATALOG).find((d) => d.id === order.orderId);
  if (!def) return NextResponse.json({ error: "检查定义缺失" }, { status: 500 });

  advanceTime(s, 2); // 判读耗时
  if (!order.released) {
    const { snapshot } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: false });
    return NextResponse.json({ released: false, etaMin: Math.max(0, order.placedAt + def.releaseAfterMin - s.simMinute), snapshot });
  }
  if (!order.viewed) {
    order.viewed = true;
    appendEvent(s, "RESULT_VIEWED", { orderId: order.orderId, name: def.name });
  }
  const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
  return NextResponse.json({
    released: true, orderId: order.orderId, name: def.name,
    result: def.result,
    secondReleased: order.secondReleased ?? false,
    secondResult: order.secondReleased ? def.secondResult ?? null : null,
    tutor, snapshot,
  });
}
