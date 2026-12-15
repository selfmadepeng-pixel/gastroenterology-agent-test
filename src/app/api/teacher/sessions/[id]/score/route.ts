import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getAllUsers, getHistory, getSession, realMinutesOfSession } from "@/lib/server/store";
import { studentCaseDisplay } from "@/lib/domain/case-data";
import { RUBRIC_VERSION } from "@/lib/domain/rubric-data";
import { buildEvidenceIndex, describeEvent } from "@/lib/server/describe-event";

// GET：教师评分详情（任务E）
// 五维得分 + 细目得分/扣分 + 统一评分事件流 + 原始操作时间线 + 评分规则 + 触发证据 + 安全事件 + 提示使用
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s) {
    // 历史种子会话（演示数据）：非实时 Session，基于历史五维评分构造只读视图
    const h = getHistory().find((x) => x.id === id);
    if (!h) return NextResponse.json({ error: "会话不存在或已被清理" }, { status: 404 });
    return NextResponse.json({
      historical: true,
      session: {
        id: h.id,
        studentId: "",
        studentName: h.studentName,
        className: h.className,
        caseId: h.caseId,
        caseTitle: h.caseTitle,
        caseVersionId: "",
        rubricVersionId: "",
        status: "completed",
        stage: "done",
        simMinute: h.simMinutes,
        realMinutes: h.realMinutes,
        completedAt: h.completedAt,
        finalScore: h.finalScore,
      },
      // 历史会话评分（仅五维归一化分 + 总分 + 安全事件 + 导师介入，无逐条评分事件/操作时间线）
      historyScore: {
        finalScore: h.finalScore,
        moduleScore: h.moduleScore,
        competencyScore: h.competencyScore,
        dimensions: [
          { code: "FLOW", title: "诊疗流程规范", score: h.competency.flow },
          { code: "KNOW", title: "医学知识掌握", score: h.competency.know },
          { code: "DECIDE", title: "临床决策能力", score: h.competency.decide },
          { code: "THINK", title: "诊疗思维能力", score: h.competency.think },
          { code: "COMM", title: "医患沟通与人文关怀", score: h.competency.comm },
        ],
        safetyEvents: h.safetyEvents,
        tutorL: h.tutorL,
        simMinutes: h.simMinutes,
        realMinutes: h.realMinutes,
        completedAt: h.completedAt,
      },
      score: null,
      rubric: {
        id: RUBRIC_VERSION.id,
        name: RUBRIC_VERSION.name,
        moduleItems: RUBRIC_VERSION.moduleItems,
        competencyItems: RUBRIC_VERSION.competencyItems,
      },
      timeline: [],
      hintUsage: { l1: h.tutorL[0], l2: h.tutorL[1], l3: h.tutorL[2], total: h.tutorL[0] + h.tutorL[1] + h.tutorL[2], details: [] },
      evidenceIndex: {},
    });
  }

  const stu = getAllUsers().find((u) => u.id === s.studentId);
  const display = studentCaseDisplay(s.caseId);
  return NextResponse.json({
    session: {
      id: s.id,
      studentId: s.studentId,
      studentName: stu?.name ?? "学生",
      caseId: s.caseId,
      caseTitle: display?.title ?? s.caseId,
      caseVersionId: s.caseVersionId,
      rubricVersionId: s.rubricVersionId,
      status: s.status,
      stage: s.stage,
      simMinute: s.simMinute,
      realMinutes: realMinutesOfSession(s),
      completedAt: s.completedAt ?? null,
      finalScore: s.score?.finalScore ?? null,
    },
    // 完整评分结果（含 dimensions 细目 / events 统一评分事件流 / safetyEvents / autonomy）；未完成评分为 null
    score: s.score ?? null,
    // 完整评分规则（量表版本 + 全部细目 + 五维定义），供教师对照查验
    rubric: {
      id: RUBRIC_VERSION.id,
      name: RUBRIC_VERSION.name,
      moduleItems: RUBRIC_VERSION.moduleItems,
      competencyItems: RUBRIC_VERSION.competencyItems,
    },
    // 学生原始操作时间线（全量事件可读化）
    timeline: s.events.map((e) => ({
      seq: e.seq,
      id: e.id,
      type: e.type,
      simMinute: e.simMinute,
      label: describeEvent(e),
    })),
    // 提示使用统计与明细（次数 + 级别 + 环节）
    hintUsage: {
      l1: s.tutor.filter((t) => t.level === 1).length,
      l2: s.tutor.filter((t) => t.level === 2).length,
      l3: s.tutor.filter((t) => t.level === 3).length,
      total: s.tutor.length,
      details: s.tutor.map((t) => ({
        id: t.id,
        level: t.level,
        stage: t.stage ?? null,
        at: t.at,
        reasonCode: t.reasonCode,
        triggerType: t.triggerType,
        source: t.source,
        teacherName: t.teacherName ?? null,
        message: t.message,
      })),
    },
    // 事件 id → 可读证据（评分事件 evidenceEventIds 反查用）
    evidenceIndex: buildEvidenceIndex(s),
  });
}
