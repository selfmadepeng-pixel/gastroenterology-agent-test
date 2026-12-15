import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { appendEvent, newId } from "@/lib/domain/engine";
import type { Session, TutorIntervention } from "@/lib/domain/types";
import { INQUIRY_TOPICS, ORDER_CATALOG } from "@/lib/domain/case-data";
import { getSimProfile } from "@/lib/domain/sim-profiles";
import { buildTutorMessages, createLLMClient, invokeWithFallback } from "@/lib/server/llm";
import { buildSnapshot } from "@/lib/server/session-service";

// 申请启发（三级启发机制）：
// - 默认不主动弹出任何学习提示（L1 自动触发已移除；仅 L2/L3 安全与流程兜底自动触发）。
// - 学生主动点击"申请启发"获取；同一会话内申请次数决定级别递进：第 1 次 L1 → 第 2 次 L2 → 第 3 次起 L3。
// - L1 只提醒任务缺口；L2 提示思考方向；L3 提供有限知识支架——均不得出现标准诊断或治疗答案。
// - 每次提示记录级别、时间（虚拟分钟）与当前阶段（事件 payload + TutorIntervention）。
// 确定性上下文 → Kimi 润色，Kimi 不可用时按当前进度生成模板引导；流程不中断。

/** 三级启发的确定性文案焦点（模板降级与 LLM 上下文共用；全部中性，不泄露答案） */
function hintFocus(s: Session, level: 1 | 2 | 3): string {
  // 按病例档案解析话题/检查目录（AOSC 用 INQUIRY_TOPICS/ORDER_CATALOG）；文案保持中性引导不泄题
  const prof = getSimProfile(s.caseId);
  const topics = prof ? prof.inquiryTopics : INQUIRY_TOPICS;
  const orders = prof ? prof.orders : ORDER_CATALOG;
  switch (s.stage) {
    case "inquiry": {
      const missingA = topics.filter((t) => t.tier === "A" && !s.askedTopics.includes(t.id));
      if (missingA.length === 0) {
        return "关键病史已基本覆盖。可以整理问诊报告，进入下一环节验证你的判断。";
      }
      if (level === 1) {
        return `你已采集 ${s.askedTopics.length} 个话题。目前获得的信息还不能解释全部病情——对照病史结构（主诉/现病史/伴随症状/既往与背景）看看还有哪些缺口。`;
      }
      if (level === 2) {
        return "可以继续了解疼痛的特征（部位、性质、有无放射）以及伴随的全身表现——体温变化、皮肤与排泄物变化、进食与消化情况，再到既往疾病与院外经过。";
      }
      return "尝试从三个方面整理问诊信息：感染表现（体温与全身反应）、局部病变的定位证据（疼痛特点、皮肤与排泄物变化）、器官功能与灌注线索（尿量、神志、精神）。";
    }
    case "exam": {
      if (!s.examPrepDone) {
        return level === 1
          ? "开始查体之前，想想临床上进入床旁首先要完成哪些准备——对患者权益与安全意味着什么？"
          : "查体前先完成床旁准备：核对身份、说明目的征得配合、手卫生、隐私保护。";
      }
      const key = ["vital_temp", "vital_bp", "abd_palpate_tenderness"].filter((id) => !s.performedExams.includes(id));
      if (key.length > 0) {
        if (level === 1) return "目前获得的客观体征还不能完整支撑严重度判断——对照查体目录看看哪些核心项目还没做。";
        if (level === 2) return "优先补齐客观生命体征（体温、血压）与腹部触诊——它们直接决定你对病情轻重的判断。";
        return "查体按「全身状态 → 生命体征 → 腹部 视→听→叩→触」推进，特别留意提示局部病变定位与腹膜刺激的体征。";
      }
      return "查体证据已经不少了。哪些阳性发现支持你的初步判断？可以整理初步诊断报告了。";
    }
    case "workup": {
      const placedEss = orders.filter((o) => o.priority === "essential" && s.orders.some((p) => p.orderId === o.id));
      if (placedEss.length < 3) {
        if (level === 1) return "当前开立的检查还不足以验证初步判断——对照必查项目清单，看看缺口在哪里。";
        if (level === 2) return "想想需要同时回答两个问题：体内有没有感染、病变的部位与性质是什么。哪些检查分别能回答这两个问题？";
        return "用三层证据构建链条：感染指标（血常规/炎症指标）、器官与灌注功能（肝功能/血气分析等）、形态学证据（影像）。三者缺一不可。";
      }
      const unviewed = s.orders.filter((o) => o.released && !o.viewed).length;
      if (unviewed > 0) return `已有 ${unviewed} 项结果回报未判读。先逐条判读——哪一条最能改变你的严重度判断？`;
      return "证据链正在闭合。把各组证据放在一起，它们共同指向什么？";
    }
    case "diagnosis": {
      if (level === 1) return "把三组证据放在一起：症状体征、实验室、影像。目前获得的信息是否足以支撑一个明确的诊断与严重度判断？";
      if (level === 2) return "先锁定器官系统，再判断病变性质，最后评估全身影响——按这个顺序组织你的诊断思路。";
      return "用「定性（病变性质）+ 定位（器官系统）+ 定量（严重度分级）」的框架书写诊断与诊断依据，每条依据注明证据来源。";
    }
    case "treatment": {
      if (s.treatments.length === 0) {
        if (level === 1) return "诊断已明确，但治疗尚未启动——先想清楚：对这名患者，当前最紧急的问题是什么？";
        if (level === 2) return "围绕五个问题组织思路：①当前最紧急的问题是什么？②是否需要复苏与监测？③是否需要经验性抗感染？④是否存在感染源控制的指征？⑤治疗后需要观察哪些变化？";
        return "按病情紧迫度排定措施优先级：先处理威胁生命的问题，再针对病因与感染来源，同时想好每一类措施之后的疗效观察点。具体措施仍需你自主填写。";
      }
      if (level === 3) return "复评你的方案：当前最紧急的问题是否被优先覆盖？感染治疗与感染源处理是否都有安排？治疗后你计划观察哪些变化来判断方案是否有效？";
      return "方案已经启动。对照病情演化复评：方案对当前最紧急问题的覆盖是否到位？还缺哪一类措施？";
    }
    case "done":
      return "全部环节已完成。回顾一下：哪一步的决策对病程走向影响最大？";
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束，无法申请启发" }, { status: 400 });

  // 频率限制：每 10 个虚拟分钟最多申请 1 次
  const last = [...s.tutor].reverse().find((t) => t.reasonCode === "student_request");
  if (last && s.simMinute - last.at < 10) {
    return NextResponse.json(
      { error: `导师刚给过启发（${10 - (s.simMinute - last.at)} 分钟后可再次申请）`, intervention: last },
      { status: 429 },
    );
  }

  // 级别递进：按本会话内学生申请次数 第1次→L1 / 第2次→L2 / 第3次起→L3
  const priorRequests = s.tutor.filter((t) => t.reasonCode === "student_request").length;
  const level = Math.min(3, priorRequests + 1) as 1 | 2 | 3;

  const focus = hintFocus(s, level);
  const client = createLLMClient(request);
  const { text, source } = await invokeWithFallback(
    client,
    buildTutorMessages(s, level, "student_request"),
    () => focus,
  );
  // 若 LLM 输出不可用，回退到确定性焦点文案，保证启发与进度相关且级别口径正确
  const message = source === "ai" && text.length > 8 ? text : focus;

  const beforeSeq = s.events.length;
  const intervention: TutorIntervention = {
    id: newId("tutor"),
    level,
    triggerType: "student_request",
    reasonCode: "student_request",
    message,
    at: s.simMinute,
    stage: s.stage,
    source: source === "ai" ? "ai" : "template",
  };
  s.tutor.push(intervention);
  // 记录级别、时间（simMinute/at）与当前阶段，供过程评价追溯
  appendEvent(s, "TUTOR_INTERVENED", {
    level, reasonCode: "student_request", source: intervention.source, stage: s.stage, before_event_seq: beforeSeq,
  });

  return NextResponse.json({ intervention, snapshot: buildSnapshot(s) });
}
