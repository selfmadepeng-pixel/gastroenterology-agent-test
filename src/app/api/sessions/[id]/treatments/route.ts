import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { TREATMENT_CATALOG } from "@/lib/domain/case-data";
import { getSimProfile } from "@/lib/domain/sim-profiles";
import { advanceTime, appendEvent, hasTreatment, latestDiagnosis } from "@/lib/domain/engine";
import { stageGateError } from "@/lib/domain/reports";
import { postActionPipeline } from "@/lib/server/session-service";

// GET：治疗目录（学生可见：名称/层级/是否已执行/前置条件；禁忌项不标注身份）
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在" }, { status: 404 });
  const treatmentCatalog = getSimProfile(s.caseId)?.treatments ?? TREATMENT_CATALOG;
  return NextResponse.json({
    catalog: treatmentCatalog.map((t) => ({
      id: t.id, name: t.name, layer: t.layer,
      requiresDiagnosis: !!t.requiresDiagnosis,
      performed: s.treatments.some((p) => p.treatmentId === t.id),
    })),
  });
}

// POST：治疗动作（服务端校验禁忌与前置诊断）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束" }, { status: 400 });
  const gate = stageGateError(s, "treatments");
  if (gate) return NextResponse.json({ error: gate }, { status: 409 });

  const body = (await request.json().catch(() => null)) as { treatmentId?: string } | null;
  const prof = getSimProfile(s.caseId);
  const treatmentCatalog = prof ? prof.treatments : TREATMENT_CATALOG;
  const def = treatmentCatalog.find((t) => t.id === body?.treatmentId);
  if (!def) return NextResponse.json({ error: "治疗项目不存在" }, { status: 400 });

  if (def.requiresDiagnosis && !latestDiagnosis(s)) {
    return NextResponse.json({ error: "需先提交诊断并明确严重度，才能实施该类操作" }, { status: 400 });
  }
  if (s.treatments.some((t) => t.treatmentId === def.id)) {
    return NextResponse.json({ error: "该治疗已执行" }, { status: 400 });
  }

  advanceTime(s, def.costMin);
  s.treatments.push({ treatmentId: def.id, at: s.simMinute });

  const warnings: string[] = [];
  if (def.kind === "vasopressor" && !hasTreatment(s, "fluid")) {
    warnings.push("未充分液体复苏即使用血管活性药，存在组织灌注进一步受损风险。");
  }
  if (def.kind === "surgery" && s.condition === "shock") {
    warnings.push("休克未纠正时急诊手术风险极高，微创引流通常为更优选择。");
  }
  if (def.kind === "contraindicated") {
    appendEvent(s, "TREATMENT_ORDERED", { treatmentId: def.id, name: def.name, contraindicated: true });
    appendEvent(s, "SAFETY_EVENT_RAISED", {
      code: "contraindicated_treatment",
      title: `明显禁忌治疗：${prof ? prof.contraindicatedReason : "急腹症未明诊断使用吗啡（掩盖病情+低血压风险）"}`,
    });
    const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
    return NextResponse.json({ performed: true, contraindicated: true, effectNote: def.effectNote, warnings, tutor, snapshot });
  }

  appendEvent(s, "TREATMENT_ORDERED", { treatmentId: def.id, name: def.name, layer: def.layer, kind: def.kind });
  const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
  return NextResponse.json({ performed: true, effectNote: def.effectNote, warnings, tutor, snapshot });
}
