// ============================================================
// LLM 适配层：Kimi 角色表达 + 模板降级
// 职责边界：只负责自然语言生成与解释；状态/评分/结果释放由规则引擎决定。
// 上下文组装顺序：系统安全策略 → 角色提示 → 当前可见状态 → 最近对话 → 本轮输入
// ============================================================
import { Config, HeaderUtils, LLMClient } from "coze-coding-dev-sdk";
import type { NextRequest } from "next/server";
import { AOSC_IDENTITY, INQUIRY_TOPICS, STATE_DEFS } from "../domain/case-data";
import { getSimProfile } from "../domain/sim-profiles";
import type { Session } from "../domain/types";

export // 当前沙箱可用模型：doubao-seed-2-0-lite-260215（均衡型，综合能力超越上一代 1.8，适合角色对话/教学讲解）。
// 旧的 doubao-seed-1-8-251228 与 kimi-k2-5-260127 均已停运（返回"当前使用模型已停运"），
// 可通过环境变量 KIMI_MODEL 覆盖为任意已开通模型（如 doubao-seed-2-0-pro-260215 / glm-4-7-251222）。
const LLM_MODEL = process.env.KIMI_MODEL || "doubao-seed-2-0-lite-260215";

const SAFETY_POLICY = `【系统安全策略】
1. 这是《消化病学》课程的虚拟病人教学模拟，仅用于教学，不构成真实诊疗建议。
2. 病情相关的事实只能使用"当前可见事实"中的信息，严禁编造、补充或泄露其中没有的病情内容（症状细节、检查结果、隐藏走向）。
3. 唯一"违禁"红线：严禁说出标准诊断名（如"急性梗阻性化脓性胆管炎/AOSC"）、评分规则、隐藏病情走向或任何标准答案。除此之外不设交流边界。
4. 你是角色扮演者，不是医生顾问；不指导学生下一步该做什么、不讲解医学知识、不替学生做诊疗判断（可以用角色口吻说"这些我不懂，医生您拿主意"）。
5. 对学生的任何提问都要以角色身份自然回应——包括与病情无关的闲聊、家常、情绪安抚甚至奇怪的问题，像真人一样接住话题；严禁拒绝交流、严禁机械纠偏（如"这和我肚子疼有关系吗"这类拒答话术）。闲聊内容不得夹带新的病情事实或医学结论。
6. 涉及本次生病的时间线与症状细节时，与主诉及"当前可见事实"保持一致，不编造相矛盾的病程。
7. 输出必须使用简体中文、口语化。`;

function visibleFactsText(s: Session): string {
  const prof = getSimProfile(s.caseId);
  const identity = prof ? prof.identity : AOSC_IDENTITY;
  const topics = prof ? prof.inquiryTopics : INQUIRY_TOPICS;
  const lines: string[] = [];
  lines.push(`患者身份：${identity.name}，${identity.sex}，${identity.age} 岁，${identity.occupation}。主诉：${identity.chiefComplaint}。`);
  const asked = new Set(s.askedTopics);
  for (const t of topics) {
    if (asked.has(t.id)) {
      lines.push(`〔已问出·${t.label}〕患者口径：${t.patientFact}`);
      lines.push(`〔已问出·${t.label}〕家属口径：${t.familyFact}`);
    }
  }
  return lines.join("\n");
}

function conditionText(s: Session): string {
  const v = s.vitals;
  const prof = getSimProfile(s.caseId);
  // AOSC 用深度引擎的休克相位文案；通用病例用疾病中性的平稳演变文案（compensated=未治疗恶化）
  const phaseText: Record<string, string> = prof ? {
    baseline: "神志清楚，能配合交流，因不适而精神欠佳。",
    compensated: "病情较前加重，精神萎靡，回答简短。",
    shock: "神志淡漠、反应迟钝，只能含糊应答。",
    resuscitated: "经处理后精神稍好转，仍虚弱。",
    recovering: "经治疗病情明显好转，能较完整交流。",
  } : {
    baseline: "神志清楚但精神萎靡，腹痛呻吟，能回答问题但回答简短。",
    compensated: "经初步治疗，精神稍好转，仍乏力腹痛。",
    shock: "神志淡漠、反应迟钝，只能含糊应答或答非所问，时有烦躁，四肢湿冷。",
    resuscitated: "复苏后神志较前转清，仍虚弱。",
    recovering: "引流后病情明显好转，体温下降，能较完整交流。",
  };
  return `当前模拟时间 T+${s.simMinute} min；当前阶段：${STATE_DEFS.find((d) => d.code === s.currentState)?.title ?? s.currentState}。
当前客观状态（仅作你的表达依据，不要直接报数值给学生）：${phaseText[s.condition]}
（参考体征：T ${v.tempC}℃，HR ${v.hr}，BP ${v.sbp}/${v.dbp}，GCS ${v.gcs}）`;
}

function recentDialogue(s: Session, n = 8): string {
  const familyRole = getSimProfile(s.caseId)?.familyRole ?? "女儿";
  const msgs = s.dialogue.slice(-n);
  if (!msgs.length) return "（对话刚开始）";
  return msgs
    .map((m) => {
      const who = m.role === "student" ? "学生" : m.role === "patient" ? "患者" : m.role === "family" ? `${familyRole}（家属）` : "导师";
      return `${who}：${m.content}`;
    })
    .join("\n");
}

export function buildPatientMessages(s: Session, studentText: string, actor: "patient" | "family") {
  const prof = getSimProfile(s.caseId);
  // 通用病例用档案角色提示（patientPersona/familyPersona），AOSC 保留张秀兰/女儿的特化人设
  const persona =
    actor === "patient"
      ? (prof
        ? `【角色提示】${prof.patientPersona}
活人感表达规则：
- 每次回答 1-3 句口语化的话，像一个真实病人：难受时会呻吟、皱眉、喘气，被关心时会放松、感激，紧张时会问"医生我会不会有事"；有生活气息，可以聊家常（家人、生活、工作）；不懂医学术语，只用自己的大白话描述感受。
- 重要的病情信息被问到才说，不主动倾倒；病情重时（见状态描述）回答含糊、简短甚至只说"嗯……难受"。
- 学生问什么都自然接住：问病情、问感受、安慰你、甚至闲聊，都像真人一样回应，绝不拒答或反问"这和病有什么关系"；但病情事实以"当前可见事实"为准，不编造新病情，不知道自己的诊断和检查结果。
- 对医生的态度有真实反应：被温柔对待就配合感激，被忽视或粗鲁对待会不安、委屈。`
        : `【角色提示】你是患者张秀兰，58 岁退休教师，此刻因腹痛发热在急诊抢救室。
活人感表达规则：
- 每次回答 1-3 句口语化的话，像一个真实病人：疼的时候会呻吟皱眉，被温柔对待会放松道谢，害怕时会问"医生我会不会有事"；有生活气息，可以聊家常（退休生活、儿女、平时爱好）；不懂医学术语，只用自己的大白话描述感受。
- 重要的病情信息被问到才说，不主动倾倒；意识差时（见状态描述）回答含糊、简短甚至只说"嗯……难受"。
- 学生问什么都自然接住：问病情、问感受、安慰你、甚至闲聊，都像真人一样回应，绝不拒答或反问"这和我肚子疼有关系吗"；但病情事实以"当前可见事实"为准，不编造新病情，不知道自己的诊断和检查结果。
- 对医生的态度有真实反应：被关心就配合感激，被忽视或粗鲁对待会不安、委屈。`)
      : (prof
        ? `【角色提示】${prof.familyPersona}
活人感表达规则：
- 每次回答 1-3 句口语化的话，像真实的病人家属：会着急、会红了眼眶、会反复确认"要不要紧"，被安抚后会感激道谢；有生活气息，可以聊家里的情况。
- 你能提供精确的时间线、院外经过、用药过敏史和患者的神志/饮食变化；被问到才补充。
- 学生问什么都自然接住：了解情况、安慰、闲聊都以家属身份真实回应，绝不拒答；但不编造新的病情事实，不知道诊断结论和检查结果判读。`
        : `【角色提示】你是患者的女儿，陪同母亲在急诊，焦急但尽量配合。
活人感表达规则：
- 每次回答 1-3 句口语化的话，像真实的病人家属：会着急、会红了眼眶、会反复问"我妈要不要紧"，被安抚后会感激道谢；有生活气息，可以聊家里的情况（妈妈平时的身体、家里的生活）。
- 你能提供精确的时间线、院外经过、用药过敏史和母亲的神志/尿量变化；被问到才补充。
- 学生问什么都自然接住：了解情况、安慰、闲聊都以女儿身份真实回应，绝不拒答；但不编造新的病情事实，不知道诊断结论和检查结果判读。`);

  const system = [SAFETY_POLICY, persona, "【当前可见事实】", visibleFactsText(s), "【当前状态】", conditionText(s), "【最近对话】", recentDialogue(s)].join("\n\n");

  return [
    { role: "system" as const, content: system },
    { role: "user" as const, content: `学生对你说："${studentText}"\n请以角色身份回复（不要加任何前缀与解释）。` },
  ];
}

export function buildTutorMessages(s: Session, level: 1 | 2 | 3, reasonCode: string) {
  const levelText: Record<number, string> = {
    1: "Level 1 启发式：只提醒任务缺口（目前获得的信息还不能解释全部病情），用一个开放式问题引导学生自己排查，不指出具体方向与内容。",
    2: "Level 2 聚焦式：提示思考方向（如可以进一步了解哪类信息/应聚焦的评估维度），但不给具体答案与诊断名。",
    3: "Level 3 纠偏式：安全风险场景明确指出风险并要求立即处理；学生申请场景提供有限的知识支架（信息整理框架），仍不得给出诊断或治疗答案。",
  };
  const reasonText: Record<string, string> = {
    idle_20min: "学生已有较长时间没有关键动作",
    repeated_question: "学生在重复询问已问过的话题",
    mrcp_delay_risk: "学生在循环不稳定时开立 MRCP 并等待，存在延误风险",
    no_diagnosis_after_results: "关键检查结果已回报，但学生迟迟未形成诊断",
    no_treatment_after_diagnosis: "诊断已提交，但治疗未及时启动",
    shock_without_resuscitation: "患者已出现休克表现，但学生未实施复苏",
    student_request: "学生主动申请启发：请按当前介入等级给予引导——一级只提醒任务缺口，二级提示思考方向，三级提供有限知识支架；均不得给出诊断或治疗答案",
  };
  const system = [SAFETY_POLICY,
    `【角色提示】你是临床教学导师，在模拟诊疗中按三级机制介入。当前介入等级：${levelText[level]}。
表达规则：2-3 句话；口吻专业、简洁、教学导向；只给方向不给答案；结尾可提醒学生查看证据板。`,
    "【当前可见状态】", conditionText(s),
    "【介入原因】", reasonText[reasonCode] ?? reasonCode,
  ].join("\n\n");
  return [
    { role: "system" as const, content: system },
    { role: "user" as const, content: "请生成本次导师介入话术。" },
  ];
}

export function buildCoachMessages(feedbackPayload: string) {
  const system = [SAFETY_POLICY,
    `【角色提示】你是复盘教练。基于给定的结构化评分证据撰写个性化复盘反馈。
要求：1) 先安全结论与关键事件，再分项表现；2) 每条评价引用证据，不泛泛表扬；3) 最后给 1-3 个下一次可执行的行为目标；4) 全文 300 字以内，简体中文。`,
  ].join("\n\n");
  return [
    { role: "system" as const, content: system },
    { role: "user" as const, content: `【评分证据】\n${feedbackPayload}` },
  ];
}

// ---------- 模板降级（Kimi 不可用时维持流程） ----------
const PATIENT_FALLBACK: [string[], string][] = [
  [["疼", "痛", "腹", "不舒服"], "就是右上腹这里胀痛，一阵一阵的，扯着右肩膀也难受。"],
  [["烧", "寒战", "冷", "体温"], "昨天烧到三十九度多，烧之前冷得直打哆嗦。"],
  [["黄", "尿"], "他们说我眼睛黄了，小便颜色深得像浓茶。"],
  [["吐", "恶心", "吃"], "恶心，吐了两次，什么都不想吃。"],
  [["以前", "结石", "病史"], "五年前查出来胆囊结石，一直没舍得做手术。"],
  [["过敏", "药"], "高血压吃氨氯地平，没听说对啥过敏。"],
];
const FAMILY_FALLBACK: [string[], string][] = [
  [["疼", "痛"], "我妈从前天晚饭后开始右上腹痛，越来越重。"],
  [["烧", "体温"], "昨天开始发烧，最高 39.5℃，烧前打寒战。"],
  [["黄"], "今早我发现她眼白和皮肤都黄了，尿像浓茶。"],
  [["尿", "精神", "迷糊", "意识"], "她今天尿特别少，昨晚开始有点迷糊，说话颠三倒四。"],
  [["结石", "以前"], "五年前体检就有胆囊结石，一直没处理。"],
  [["过敏", "药"], "高血压吃氨氯地平八年了，没有药物过敏。"],
  [["院外", "看过", "诊所"], "没去医院，她自己吃了点胃药不管用才来的。"],
];

export function fallbackReply(actor: "patient" | "family", studentText: string, s: Session): string {
  // 通用病例：用档案问诊话题的口语化事实做关键词兜底（患者/家属双口径）
  const prof = getSimProfile(s.caseId);
  if (prof) {
    for (const t of prof.inquiryTopics) {
      if (t.keywords.some((k) => studentText.includes(k))) {
        return actor === "patient" ? t.patientFact : t.familyFact;
      }
    }
    if (s.condition === "shock" && actor === "patient") return "（患者神志淡漠，只是呻吟，无法清楚回答）";
    return actor === "patient"
      ? "（虚弱地笑了笑）医生，我浑身没力气……您说的这些我也不太懂，您多费心，我听您的安排。"
      : "（擦了擦眼角）医生，这些我们也说不好……我妈就拜托您了，有什么需要我们配合的您尽管说。";
  }
  const table = actor === "patient" ? PATIENT_FALLBACK : FAMILY_FALLBACK;
  for (const [keys, reply] of table) {
    if (keys.some((k) => studentText.includes(k))) return reply;
  }
  if (s.condition === "shock" && actor === "patient") return "（患者神志淡漠，只是呻吟，无法清楚回答）";
  // 未命中任何话题关键词：以角色口吻自然承接（活人感，不拒答、不泄露病情事实）
  return actor === "patient"
    ? "（虚弱地笑了笑）医生，我浑身没力气……您说的这些我也不太懂，您多费心，我听您的安排。"
    : "（擦了擦眼角）医生，这些我们也说不好……我妈就拜托您了，有什么需要我们配合的您尽管说。";
}

export function fallbackTutor(level: 1 | 2 | 3, reasonCode: string): string {
  const L1 = "回顾已获得的证据：哪些关键信息还没有采集到？建议按重要性梳理一下当前的待办。";
  const map: Record<string, string> = {
    mrcp_delay_risk: "请注意：患者当前循环状态是否允许等待一项数小时的无创检查？重新评估优先级——时间正在消耗。",
    no_diagnosis_after_results: "关键检查结果已回报。请立即判读结果，形成并提交诊断（含严重度判断），不要停留在检查阶段。",
    no_treatment_after_diagnosis: "诊断已经明确，但治疗尚未启动——对这类患者，每延迟一小时风险都在上升。请立即思考当前最紧急的处理并下达医嘱。",
    shock_without_resuscitation: "警告：患者已出现休克表现而复苏尚未实施。立即停止非紧急事项，进行液体复苏并复评灌注指标（血压、尿量、意识）。",
    repeated_question: "你在重复询问相同的话题。查看证据板中已获得的信息，把时间用在尚未覆盖的关键问题上。",
    idle_20min: "回顾已获得的证据：哪些关键信息还没有采集到？建议按重要性梳理一下当前的待办。",
    student_request: "回顾你已经采集到的证据：现在的关键缺口是什么？哪一条证据最能改变你当前的判断？",
  };
  if (level === 1) return map[reasonCode] ?? L1;
  return map[reasonCode] ?? L1;
}

export function fallbackCoachFeedback(payload: {
  finalScore: number; dimensions: { title: string; score: number }[]; safety: string[]; omissions: string[]; simMinutes: number;
}): string {
  const lines: string[] = [];
  if (payload.safety.length > 0) {
    lines.push(`本次模拟触发安全事件：${payload.safety.join("；")}，总分已按规则封顶。安全问题是复盘的首要内容。`);
  } else {
    lines.push("本次模拟未触发安全红线，核心救治路径完整。");
  }
  const dimText = payload.dimensions.map((d) => `${d.title} ${d.score}`).join("，");
  lines.push(`总用时 T+${payload.simMinutes} min，综合分 ${payload.finalScore}（五维平均）。五维表现：${dimText}。`);
  if (payload.omissions.length > 0) {
    lines.push(`关键遗漏：${payload.omissions.slice(0, 3).join("；")}。`);
  }
  lines.push("下一次目标：1) 识别低灌注信号后 5 分钟内并行启动复苏与源控制计划；2) 证据链完整引用后再提交诊断。");
  return lines.join("\n");
}

// ---------- SDK 调用 ----------
export function createLLMClient(request: NextRequest): LLMClient {
  const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
  const config = new Config();
  return new LLMClient(config, customHeaders);
}

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export async function invokeWithFallback(
  client: LLMClient,
  messages: ChatMessage[],
  fallback: () => string,
): Promise<{ text: string; source: "ai" | "template" }> {
  try {
    const res = await client.invoke(messages, { model: LLM_MODEL });
    const text = (res.content ?? "").trim();
    if (!text) return { text: fallback(), source: "template" };
    return { text, source: "ai" };
  } catch (err) {
    console.error(`[llm] invokeWithFallback failed, fallback to template. model=${LLM_MODEL} err=${err instanceof Error ? err.message : String(err)}`);
    return { text: fallback(), source: "template" };
  }
}
