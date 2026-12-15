import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { advanceTime, appendEvent, commGapsForSession, newId } from "@/lib/domain/engine";
import { judgeDiagnosisCorrect, stageGateError } from "@/lib/domain/reports";
import { postActionPipeline } from "@/lib/server/session-service";
import { getSimProfile } from "@/lib/domain/sim-profiles";
import type { DiagnosisRecord } from "@/lib/domain/types";

// POST：提交/更新诊断（版本化；过早确诊不改变服务端状态）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束" }, { status: 400 });
  const gate = stageGateError(s, "diagnoses");
  if (gate) return NextResponse.json({ error: gate }, { status: 409 });

  const body = (await request.json().catch(() => null)) as {
    primary?: string; severity?: "mild" | "moderate" | "severe"; etiology?: string;
    differentials?: string[]; differentialItems?: { name?: string; basis?: string }[]; evidence?: string[];
  } | null;
  const primary = (body?.primary ?? "").trim();
  if (primary.length < 2) return NextResponse.json({ error: "请填写主诊断" }, { status: 400 });

  advanceTime(s, 5);
  const correct = judgeDiagnosisCorrect(primary, getSimProfile(s.caseId));
  const releasedCount = s.orders.filter((o) => o.released).length;
  const premature = s.simMinute < 20 && releasedCount === 0; // 证据不足过早确诊

  // 结构化鉴别诊断条目（诊断名 + 对应依据）；differentials 名称数组与之保持同源
  const differentialItems = (body?.differentialItems ?? [])
    .map((d) => ({ name: String(d?.name ?? "").trim(), basis: String(d?.basis ?? "").trim() }))
    .filter((d) => d.name.length > 0)
    .slice(0, 5);
  const differentials = differentialItems.length > 0
    ? differentialItems.map((d) => d.name)
    : (body?.differentials ?? []).map((d) => d.trim()).filter(Boolean).slice(0, 5);

  const rec: DiagnosisRecord = {
    id: newId("dx"),
    at: s.simMinute,
    primary,
    severity: body?.severity ?? "",
    etiology: (body?.etiology ?? "").trim(),
    differentials,
    differentialItems,
    evidence: (body?.evidence ?? []).map((e) => e.trim()).filter(Boolean).slice(0, 8),
    correct,
  };
  s.diagnoses.push(rec);
  appendEvent(s, "DIAGNOSIS_SUBMITTED", {
    diagnosisId: rec.id, primary, severity: rec.severity, correct, premature,
    differentials: rec.differentials, evidence: rec.evidence, version: s.diagnoses.length,
  });

  const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
  return NextResponse.json({
    submitted: true, version: s.diagnoses.length, premature,
    feedback: premature
      ? "提示：当前证据尚不充分，过早确诊不会改变病情进程，建议补充查体与检查后再提交。"
      : correct
        ? "诊断已记录。规则引擎已核收，请继续完成治疗决策。"
        : "诊断已记录。请结合证据链继续评估（诊断准确性将在复盘中评价）。",
    tutor, snapshot, commGaps: commGapsForSession(s),
  });
}
