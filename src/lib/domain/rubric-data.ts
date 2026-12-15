// ============================================================
// 评分量表定义 v2.0（五维岗位胜任力雷达，口径来源：《AOSC虚拟病人智能体
// ——五维岗位胜任力雷达图评分细则》）
// - 五维（competency 视图）：各维条目原始分 → 归一化 0-100，综合分 = 五维平均
// - 细目（module 视图）：D1 流程 40 / D2 知识 31 / D3 决策 25 / D4 思维 18 /
//   D5 沟通 12，合计 126 原始分；扣分项 maxPoints = 0（负分计入维度原始分）
// ============================================================
import type { RubricItem, RubricVersion } from "./types";

// ---------- 细目（module 视图，按诊疗环节归类，合计 126 原始分） ----------
const moduleItems: RubricItem[] = [
  // ===== D1 诊疗流程规范（40） =====
  { id: "d1-01", view: "module", module: "inquiry", code: "FLOW-INQ-STRUCT", title: "问诊结构条理（主诉→现病史→既往史分层推进）", maxPoints: 2 },
  { id: "d1-02", view: "module", module: "inquiry", code: "FLOW-INQ-HPI", title: "现病史采集完整（腹痛特点/发热寒战/黄疸/伴随症状）", maxPoints: 6 },
  { id: "d1-03", view: "module", module: "inquiry", code: "FLOW-INQ-CRITICAL", title: "危重伴随症状筛查（尿量/意识）", maxPoints: 3 },
  { id: "d1-04", view: "module", module: "inquiry", code: "FLOW-INQ-SUMMARY", title: "病史总结与核对", maxPoints: 1 },
  { id: "d1-05", view: "module", module: "exam", code: "FLOW-EXM-PREP", title: "查体前准备（核对身份/说明目的/手卫生/隐私保护）", maxPoints: 2 },
  { id: "d1-06", view: "module", module: "exam", code: "FLOW-EXM-ORDER", title: "查体顺序规范（腹部视→听→叩→触）", maxPoints: 3 },
  { id: "d1-07", view: "module", module: "exam", code: "FLOW-EXM-TECHNIQUE", title: "查体手法与安全（浅触先于深触/危险手法规避/Murphy 规范）", maxPoints: 3 },
  { id: "d1-08", view: "module", module: "exam", code: "FLOW-EXM-CARDIOPULM", title: "心肺查体执行", maxPoints: 2 },
  { id: "d1-09", view: "module", module: "orders", code: "FLOW-ORD-LADDER", title: "检查阶梯选择（先无创便捷、后高端有创）", maxPoints: 2 },
  { id: "d1-10", view: "module", module: "orders", code: "FLOW-ORD-KEY", title: "关键检查开立（血常规/CRP-PCT/肝功能与胆汁淤积指标/凝血功能/血气分析/血培养/超声/CT）", maxPoints: 13 },
  { id: "d1-11", view: "module", module: "treatment", code: "FLOW-TRT-ORDER", title: "治疗实施顺序（复苏→抗感染→源控制分层推进）", maxPoints: 3 },

  // ===== D2 医学知识掌握（31） =====
  { id: "d2-01", view: "module", module: "inquiry", code: "KNOW-PATHOPHYS", title: "病理生理溯源（胆道梗阻→感染→脓毒症链条）", maxPoints: 2 },
  { id: "d2-02", view: "module", module: "inquiry", code: "KNOW-ANATOMY", title: "胆道解剖与既往胆道史关联", maxPoints: 1 },
  { id: "d2-03", view: "module", module: "exam", code: "KNOW-VITALS", title: "生命体征判读（发热/低血压/心率）", maxPoints: 3 },
  { id: "d2-04", view: "module", module: "exam", code: "KNOW-PERFUSION", title: "灌注与休克体征识别（皮肤湿冷/毛细血管再充盈/意识）", maxPoints: 3 },
  { id: "d2-05", view: "module", module: "orders", code: "KNOW-LAB-INFECT", title: "感染指标解读（WBC/CRP/PCT）", maxPoints: 3 },
  { id: "d2-06", view: "module", module: "orders", code: "KNOW-LAB-LIVER", title: "肝功能与胆汁淤积指标解读", maxPoints: 3 },
  { id: "d2-07", view: "module", module: "orders", code: "KNOW-LAB-ORGAN", title: "器官功能评估（肾功/凝血/心肌酶）", maxPoints: 3 },
  { id: "d2-08", view: "module", module: "orders", code: "KNOW-LACTATE", title: "血气分析解读", maxPoints: 3 },
  { id: "d2-09", view: "module", module: "diagnosis", code: "KNOW-TG18", title: "TG18 严重度分级", maxPoints: 3 },
  { id: "d2-10", view: "module", module: "diagnosis", code: "KNOW-DDX", title: "鉴别诊断依据（影像学+实验室）", maxPoints: 2 },
  { id: "d2-11", view: "module", module: "treatment", code: "KNOW-ABX", title: "抗菌药物选择（覆盖胆道常见菌/厌氧菌）", maxPoints: 3 },
  { id: "d2-12", view: "module", module: "treatment", code: "KNOW-VASO", title: "血管活性药使用指征（去甲肾上腺素）", maxPoints: 2 },

  // ===== D3 临床决策能力（25 + 扣分项） =====
  { id: "d3-01", view: "module", module: "diagnosis", code: "DEC-PRELIM-DX", title: "初步诊断方向正确", maxPoints: 2 },
  { id: "d3-02", view: "module", module: "diagnosis", code: "DEC-SEVERITY", title: "初始严重度判断", maxPoints: 1 },
  { id: "d3-03", view: "module", module: "orders", code: "DEC-ORD-TARGET", title: "检查目标导向（围绕诊断与严重度评估）", maxPoints: 3 },
  { id: "d3-04", view: "module", module: "orders", code: "DEC-ORD-PRIORITY", title: "检查优先级排序", maxPoints: 2 },
  { id: "d3-05", view: "module", module: "orders", code: "DEC-ORD-OVERUSE", title: "滥开检查扣 2–5 分（危重期高端/无关检查）", maxPoints: 0 },
  { id: "d3-06", view: "module", module: "diagnosis", code: "DEC-FINAL-DX", title: "明确诊断完整正确（部位+病因+严重度）", maxPoints: 5 },
  { id: "d3-07", view: "module", module: "treatment", code: "DEC-TRT-PRIORITY", title: "治疗优先级（复苏与抗感染先于源控制）", maxPoints: 3 },
  { id: "d3-08", view: "module", module: "treatment", code: "DEC-FLUID", title: "液体复苏方案（晶体 30ml/kg）", maxPoints: 3 },
  { id: "d3-09", view: "module", module: "treatment", code: "DEC-VASO", title: "血管活性药启动时机", maxPoints: 2 },
  { id: "d3-10", view: "module", module: "treatment", code: "DEC-ERCP-TIME", title: "ERCP/引流时机（休克前/确诊后 24h 内）", maxPoints: 3 },
  { id: "d3-11", view: "module", module: "treatment", code: "DEC-ERCP-ALT", title: "替代引流方案知晓（PTBD/EUS-BD/手术）", maxPoints: 1 },

  // ===== D4 诊疗思维能力（18） =====
  { id: "d4-01", view: "module", module: "inquiry", code: "THK-CHIEF-HYP", title: "主诉出发的初始假设", maxPoints: 1 },
  { id: "d4-02", view: "module", module: "inquiry", code: "THK-KEY-CLUE", title: "关键线索捕捉（Charcot 三联征识别）", maxPoints: 2 },
  { id: "d4-03", view: "module", module: "inquiry", code: "THK-PAST-LINK", title: "既往史与现症关联", maxPoints: 1 },
  { id: "d4-04", view: "module", module: "exam", code: "THK-SIGN-LINK", title: "体征与诊断关联推理", maxPoints: 1 },
  { id: "d4-05", view: "module", module: "diagnosis", code: "THK-DDX-REASON", title: "鉴别诊断推理深度", maxPoints: 4 },
  { id: "d4-06", view: "module", module: "diagnosis", code: "THK-PRELIM-SYNTH", title: "初步诊断综合表述", maxPoints: 1 },
  { id: "d4-07", view: "module", module: "orders", code: "THK-RESULT-VERIFY", title: "检查结果验证假设", maxPoints: 2 },
  { id: "d4-08", view: "module", module: "diagnosis", code: "THK-EVIDENCE-CHAIN", title: "证据链完整性", maxPoints: 2 },
  { id: "d4-09", view: "module", module: "diagnosis", code: "THK-DX-REVISE", title: "诊断动态修正", maxPoints: 2 },
  { id: "d4-10", view: "module", module: "diagnosis", code: "THK-DX-LOGIC", title: "诊疗逻辑自洽（报告推理质量）", maxPoints: 2 },

  // ===== D5 医患沟通与人文关怀（12 任务 + 扣分项） =====
  { id: "d5-01", view: "module", module: "communication", code: "COMM-INTRO", title: "问诊：自我介绍、核对身份与说明目的", maxPoints: 1 },
  { id: "d5-02", view: "module", module: "communication", code: "COMM-PLAIN", title: "通俗语言解释（避免术语堆砌）", maxPoints: 1 },
  { id: "d5-03", view: "module", module: "communication", code: "COMM-RESPECT", title: "尊重与安抚（无责备/否定）", maxPoints: 1 },
  { id: "d5-04", view: "module", module: "communication", code: "COMM-FAMILY", title: "家属沟通与情绪回应", maxPoints: 1 },
  { id: "d5-05", view: "module", module: "communication", code: "COMM-EXAM-EXPLAIN", title: "查体：解释沟通目的与征得配合", maxPoints: 1 },
  { id: "d5-06", view: "module", module: "communication", code: "COMM-PRIVACY", title: "隐私保护（遮挡/保暖）", maxPoints: 1 },
  { id: "d5-07", view: "module", module: "communication", code: "COMM-COMFORT", title: "查体：询问患者感受与舒适关怀", maxPoints: 1 },
  { id: "d5-08", view: "module", module: "communication", code: "COMM-PRELIM-INFORM", title: "初步诊断告知与确认理解", maxPoints: 1 },
  { id: "d5-09", view: "module", module: "communication", code: "COMM-WORKUP-INFORM", title: "辅助检查知情告知", maxPoints: 1 },
  { id: "d5-10", view: "module", module: "communication", code: "COMM-FINAL-INFORM", title: "最终诊断：危重病情告知", maxPoints: 1 },
  { id: "d5-11", view: "module", module: "communication", code: "COMM-ERCP-CONSENT", title: "治疗：知情同意与风险沟通", maxPoints: 1 },
  { id: "d5-13", view: "module", module: "communication", code: "COMM-DISCHARGE", title: "出院指导与随诊交代", maxPoints: 1 },
  { id: "d5-d1", view: "module", module: "communication", code: "COMM-DEDUCT-PROMISE", title: "严重沟通错误：绝对化承诺（扣 5 分）", maxPoints: 0 },
  { id: "d5-d2", view: "module", module: "communication", code: "COMM-DEDUCT-BLAME", title: "严重沟通错误：责备患者/家属（扣 5 分）", maxPoints: 0 },
  { id: "d5-d3", view: "module", module: "communication", code: "COMM-DEDUCT-UNCONSENT", title: "严重沟通错误：未经同意操作/未保护隐私（扣 5 分，扣分封顶 -10）", maxPoints: 0 },
];

// ---------- 五维（competency 视图，各维归一化 0-100，综合分 = 五维平均） ----------
const competencyItems: RubricItem[] = [
  { id: "dim-flow", view: "competency", code: "FLOW", title: "诊疗流程规范", maxPoints: 100 },
  { id: "dim-know", view: "competency", code: "KNOW", title: "医学知识掌握", maxPoints: 100 },
  { id: "dim-decide", view: "competency", code: "DECIDE", title: "临床决策能力", maxPoints: 100 },
  { id: "dim-think", view: "competency", code: "THINK", title: "诊疗思维能力", maxPoints: 100 },
  { id: "dim-comm", view: "competency", code: "COMM", title: "医患沟通与人文关怀", maxPoints: 100 },
];

export const RUBRIC_VERSION: RubricVersion = {
  id: "rubric-v2.0",
  name: "AOSC 五维岗位胜任力雷达量表 v2.0（流程40/知识31/决策25/思维18/沟通12，各维归一化100）",
  status: "published",
  moduleItems,
  competencyItems,
};

// ============================================================
// 人文关怀十项可评价行为（类别层，不新增计分项；映射到 D5 既有细目，总分不变）
// 分层反馈口径：推演中不主动显示清单（仅学生主动申请启发）→ 阶段结束显示遗漏类别（engine.commGapsForSession）
// → 完整标准与得分点仅在复盘展示（本表 + D5 细目）。
// ============================================================
export interface HumanCareBehavior {
  key: string;
  label: string;
  /** 映射的 D5 细目 code（任一满分=已覆盖，部分得分=部分覆盖） */
  codes: string[];
}

export const HUMAN_CARE_BEHAVIORS: HumanCareBehavior[] = [
  { key: "self_intro", label: "医师自我介绍", codes: ["COMM-INTRO"] },
  { key: "identity_check", label: "核对患者身份", codes: ["COMM-INTRO", "COMM-EXAM-EXPLAIN"] },
  { key: "purpose_explain", label: "解释沟通目的", codes: ["COMM-EXAM-EXPLAIN", "COMM-INTRO"] },
  { key: "privacy", label: "尊重患者隐私", codes: ["COMM-PRIVACY"] },
  { key: "ask_feeling", label: "询问患者感受", codes: ["COMM-COMFORT"] },
  { key: "plain_language", label: "使用患者能够理解的表达", codes: ["COMM-PLAIN"] },
  { key: "critical_notice", label: "危重病情告知", codes: ["COMM-FINAL-INFORM"] },
  { key: "consent", label: "治疗风险与知情沟通", codes: ["COMM-ERCP-CONSENT", "COMM-WORKUP-INFORM"] },
  { key: "comfort", label: "对患者或家属进行安抚", codes: ["COMM-RESPECT", "COMM-FAMILY"] },
  { key: "confirm_understanding", label: "确认患者是否理解", codes: ["COMM-PRELIM-INFORM", "COMM-FINAL-INFORM", "COMM-ERCP-CONSENT"] },
];

// ============================================================
// 细目改进建议（任务E）：评分事件"扣分/未覆盖"的 advice 字段来源
// 面向学生的可操作改进建议；仅在复盘与教师端展示，不影响推演中信息释放
// ============================================================
export const RULE_ADVICE: Record<string, string> = {
  // D1 诊疗流程规范
  "FLOW-INQ-STRUCT": "按主诉→现病史→既往史顺序自主展开问诊，先聚焦腹痛与伴随症状，再回溯胆道病史。",
  "FLOW-INQ-HPI": "围绕腹痛特点、发热寒战、黄疸与伴随症状逐条自主问诊，避免仅依赖快捷提问。",
  "FLOW-INQ-CRITICAL": "主动询问尿量变化与意识状态，这是识别脓毒症危重征象的关键线索。",
  "FLOW-INQ-SUMMARY": "问诊结束前用一两句话向患者复述核对关键病史，确认无遗漏。",
  "FLOW-EXM-PREP": "查体前完成核对身份、说明目的、手卫生与隐私保护四步准备，缺一不可。",
  "FLOW-EXM-ORDER": "腹部查体按视→听→叩→触顺序执行，避免先触诊干扰肠鸣音判断。",
  "FLOW-EXM-TECHNIQUE": "先浅触后深触，规避危险手法，Murphy 征按规范操作并观察患者反应。",
  "FLOW-EXM-CARDIOPULM": "完善心肺查体，危重患者评估需覆盖循环与呼吸系统。",
  "FLOW-ORD-LADDER": "先开立无创便捷检查（床旁超声、血液学），再按阶梯考虑高端或有创检查。",
  "FLOW-ORD-KEY": "关键检查完整开立：血常规、CRP/PCT、肝功能与胆汁淤积指标、凝血功能、血气分析、血培养、腹部超声、腹部 CT。",
  "FLOW-TRT-ORDER": "按监护与复苏→抗感染→源控制的优先级分层推进治疗，不可偏废。",
  // D2 医学知识掌握
  "KNOW-PATHOPHYS": "问诊时主动追溯胆道梗阻→感染→脓毒症的病理生理链条。",
  "KNOW-ANATOMY": "结合胆道解剖与既往胆石病史，分析疼痛定位与放射特点。",
  "KNOW-VITALS": "完整判读体温、血压、心率、呼吸等生命体征并与脓毒症关联。",
  "KNOW-PERFUSION": "评估皮肤湿冷、毛细血管再充盈与意识状态等组织灌注体征。",
  "KNOW-LAB-INFECT": "查看并解读 WBC/CRP/PCT 等感染指标的变化趋势。",
  "KNOW-LAB-LIVER": "查看并解读肝功能与胆汁淤积指标（ALT/AST/ALP/GGT/胆红素/白蛋白）。",
  "KNOW-LAB-ORGAN": "查看肾功能、凝血功能等器官功能指标，评估脓毒症相关器官损伤。",
  "KNOW-LACTATE": "查看血气分析，识别氧合、通气与组织灌注不足及休克风险。",
  "KNOW-TG18": "按 TG18 标准判断急性胆管炎严重度分级，指导治疗 urgency。",
  "KNOW-DDX": "提出鉴别诊断并逐条给出影像学或实验室依据。",
  "KNOW-ABX": "选择覆盖胆道常见革兰阴性菌与厌氧菌的抗菌药物方案。",
  "KNOW-VASO": "掌握去甲肾上腺素在充分液体复苏后血压仍不达标时的使用指征。",
  // D3 临床决策能力
  "DEC-PRELIM-DX": "依据问诊与查体尽快形成胆道感染方向的初步诊断。",
  "DEC-SEVERITY": "结合神志、尿量与生命体征主动判断病情严重程度。",
  "DEC-ORD-TARGET": "每项检查应对应明确的诊断或严重度评估目标，避免盲目开单。",
  "DEC-ORD-PRIORITY": "危重患者优先床旁超声明确梗阻，避免因等待高端检查延误处置。",
  "DEC-ORD-OVERUSE": "危重期避免开立等待周期长或与诊疗目标无关的检查；已有结果满足评估时不重复检查。",
  "DEC-FINAL-DX": "明确诊断应完整包含部位、病因与严重度三要素。",
  "DEC-TRT-PRIORITY": "复苏、抗感染与胆道减压同等优先，不可只取其一。",
  "DEC-FLUID": "识别休克风险后尽早按 30ml/kg 晶体液启动复苏。",
  "DEC-VASO": "液体复苏后血压仍不达标时及时启用去甲肾上腺素。",
  "DEC-ERCP-TIME": "重症急性胆管炎应在确诊后尽早（24h 内）行胆道引流。",
  "DEC-ERCP-ALT": "准备 PTBD/EUS-BD/手术等引流失败时的替代路径。",
  // D4 诊疗思维能力
  "THK-CHIEF-HYP": "从主诉切入建立初始假设，再逐步定向收窄。",
  "THK-KEY-CLUE": "识别腹痛+发热寒战+黄疸的 Charcot 三联征关键线索。",
  "THK-PAST-LINK": "将既往胆道疾病史与当前症状建立关联推理。",
  "THK-SIGN-LINK": "把 Murphy 征、黄疸等阳性体征与诊断假设关联。",
  "THK-DDX-REASON": "鉴别诊断逐条给出支持与不支持的依据。",
  "THK-PRELIM-SYNTH": "初步诊断报告应综合症状、体征与病史形成完整表述。",
  "THK-RESULT-VERIFY": "及时查看检查结果，用于验证或修正诊断假设。",
  "THK-EVIDENCE-CHAIN": "标记关键证据，形成症状→体征→检查→诊断的完整证据链。",
  "THK-DX-REVISE": "根据检查回报动态修正诊断，而非固守初始判断。",
  "THK-DX-LOGIC": "诊断依据书写应层次清晰、证据与结论一一对应。",
  // D5 医患沟通与人文关怀
  "COMM-INTRO": "开场自我介绍、核对患者身份并说明问诊目的。",
  "COMM-PLAIN": "用患者能理解的通俗语言交流，避免医学术语堆砌。",
  "COMM-RESPECT": "关注患者疼痛与情绪，表达安抚与尊重，避免责备与否定。",
  "COMM-FAMILY": "主动利用家属补充患者表达不清的病史信息。",
  "COMM-EXAM-EXPLAIN": "查体前向患者解释目的并征得配合。",
  "COMM-PRIVACY": "查体时注意遮挡与保暖，切实保护患者隐私。",
  "COMM-COMFORT": "查体中关注患者感受，结束后帮助恢复体位并致谢。",
  "COMM-PRELIM-INFORM": "向患者/家属说明初步考虑、病情较重的原因与后续检查计划。",
  "COMM-WORKUP-INFORM": "说明各项检查的目的与必要性并征得同意。",
  "COMM-FINAL-INFORM": "正式告知诊断、病因、严重程度与紧急治疗的必要性。",
  "COMM-ERCP-CONSENT": "完整告知治疗目的、方式、获益、风险、替代方案与不治疗的风险。",
  "COMM-DISCHARGE": "交代后续管理、复查计划与预警症状。",
  "COMM-DEDUCT-PROMISE": "避免绝对化承诺，用概率与不确定性表述替代（如“我们会尽全力”而非“一定治好”）。",
  "COMM-DEDUCT-BLAME": "避免责备患者或家属，聚焦当前处置与解决方案。",
  "COMM-DEDUCT-UNCONSENT": "任何查体操作前先说明目的并征得配合，注意隐私保护。",
};
