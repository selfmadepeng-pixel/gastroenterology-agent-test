// ============================================================
// 五环节流程与报告产出（确定性规则）：
// 问诊 → 查体 → 辅助检查 → 诊断 → 治疗。
// 每环节由学生触发结束关键词并提交对应报告，评估反馈后进入下一环节。
// 治疗方案最多两轮：不完善/错误 → 给出病情演化 → 学生补充。
// ============================================================
import type { ReportEvaluation, Session, StageCode, StageReportType } from "./types";
import type { SimProfile } from "./sim-profiles";

// ---------- 环节定义 ----------
export const STAGE_DEFS: { code: StageCode; title: string; hint: string }[] = [
  { code: "inquiry", title: "问诊", hint: "围绕主诉系统采集病史，注意医患沟通与人文关怀" },
  { code: "exam", title: "查体", hint: "勾选并执行所需查体项目，腹部查体遵循 视→听→叩→触 顺序" },
  { code: "workup", title: "辅助检查", hint: "开立必要的实验室与影像学检查，等待并判读回报" },
  { code: "diagnosis", title: "诊断", hint: "结合病史、查体与检查结果，提交明确诊断报告" },
  { code: "treatment", title: "治疗", hint: "给出完整治疗方案；方案不完善时患者病情将演化" },
];

export const STAGE_ORDER: StageCode[] = ["inquiry", "exam", "workup", "diagnosis", "treatment", "done"];

export function stageRank(code: StageCode): number {
  return STAGE_ORDER.indexOf(code);
}

// 动作模块所需最低环节
export function stageGateError(s: Session, module: "exam" | "orders" | "diagnoses" | "treatments"): string | null {
  const need: Record<typeof module, StageCode> = {
    exam: "exam", orders: "workup", diagnoses: "diagnosis", treatments: "treatment",
  };
  if (stageRank(s.stage) >= stageRank(need[module])) return null;
  const cur = STAGE_DEFS.find((d) => d.code === s.stage)?.title ?? s.stage;
  const target = STAGE_DEFS.find((d) => d.code === need[module])?.title ?? need[module];
  return `当前处于「${cur}」环节：请先完成本环节并提交对应报告，再进入「${target}」操作。`;
}

// 环节推进时给学生的系统提示（智能体口吻，仅描述学生行为，不透疾病方向）
export const STAGE_ADVICE: Record<StageCode, string> = {
  inquiry: "请先完成问诊：通过自主问诊，围绕患者不适系统采集病史。",
  exam: "问诊报告已收到。现在进入查体环节：请按需勾选查体项目并执行，腹部查体应遵循 视诊→听诊→叩诊→触诊 的顺序，结束后提交初步诊断报告。",
  workup: "初步诊断已收到。现在进入辅助检查环节：请开立必要的实验室与影像学检查，等待回报并判读结果。完成后进入诊断环节。",
  diagnosis: "关键检查结果已回报。现在进入诊断环节：请提交明确诊断报告（含诊断、严重度分级与诊断依据）。",
  treatment: "明确诊断已确立。现在进入治疗环节：请先判断当前最紧急的问题，再按优先级给出你的治疗方案，并注明复评节点。",
  done: "全部诊疗环节已完成。可继续完成告知与病历，随后点击「生成评估报告 · 进入复盘」查看完整评估。",
};

// ---------- 通用工具 ----------
const has = (text: string, ...keys: string[]) => keys.some((k) => text.includes(k));
const join = (c: Record<string, string>, ...keys: string[]) => keys.map((k) => c[k] ?? "").join("；");

// ---------- 一、问诊报告（主诉/现病史/既往史） ----------
export function validateInquiryReport(c: Record<string, string>, prof?: SimProfile | null): ReportEvaluation {
  const chief = (c.chief ?? "").trim();
  const present = (c.present ?? "").trim();
  const past = (c.past ?? "").trim();
  const all = join(c, "chief", "present", "past");
  const hits: string[] = [];
  const missing: string[] = [];

  // 结构完整（40 分）：疾病无关
  let structure = 0;
  if (chief.length >= 4) { structure += 12; hits.push("主诉"); } else missing.push("主诉过简或未填写");
  if (present.length >= 30) { structure += 18; hits.push("现病史"); } else missing.push("现病史描述不充分（需 ≥30 字）");
  if (past.length >= 6) { structure += 10; hits.push("既往史"); } else missing.push("既往史/用药史未采集");

  // 关键事实（60 分）：AOSC 用 Charcot 三联征；通用病例按档案症状/背景关键词
  let facts = 0;
  if (prof) {
    const symptomKeys = [...prof.dx.basisSymptom, ...prof.inquiryTopics.filter((t) => t.tier === "A").flatMap((t) => t.keywords)];
    const bgKeys = prof.inquiryTopics.filter((t) => t.tier === "B").flatMap((t) => t.keywords);
    if (has(all, ...prof.dx.basisSymptom)) { facts += 20; hits.push("主要症状特点"); } else missing.push("未记录主要症状的部位与性质");
    if (has(all, ...symptomKeys)) { facts += 12; hits.push("症状学要点"); }
    if (has(all, "天", "小时", "前", "加重", "月", "年", "周", "逐渐", "进行性")) { facts += 14; hits.push("病程时间线"); } else missing.push("病程时间线不清");
    if (has(all, ...bgKeys, "既往", "用药", "过敏", "家族史", "史")) { facts += 14; hits.push("背景病史"); } else missing.push("既往/用药/诱因等背景病史记录不完整");
  } else {
    if (has(all, "腹痛", "右上腹", "上腹", "绞痛", "胀痛")) { facts += 18; hits.push("腹痛特点"); } else missing.push("未记录腹痛部位与性质");
    if (has(all, "发热", "寒战", "高热", "畏寒", "体温")) { facts += 18; hits.push("发热寒战"); } else missing.push("体温变化经过记录不完整");
    if (has(all, "黄疸", "皮肤黄", "巩膜黄", "尿色", "发黄")) { facts += 14; hits.push("黄疸表现"); } else missing.push("伴随症状与全身表现记录不完整，请对照问诊获得的信息补充");
    if (has(all, "天", "小时", "前", "加重")) { facts += 10; hits.push("病程时间线"); } else missing.push("病程时间线不清");
  }

  const score = structure + facts;
  const pass = score >= 55 && chief.length >= 4 && present.length >= 30;
  return {
    score, pass, hits, missing,
    comment: pass
      ? `问诊报告结构完整，关键病史要素覆盖 ${hits.length} 项，可进入查体环节。`
      : `问诊报告已收到，但存在不足：${missing.slice(0, 3).join("；")}。`,
  };
}

// ---------- 二、初步诊断报告（查体后） ----------
export function validatePrelimDiagnosis(c: Record<string, string>, prof?: SimProfile | null): ReportEvaluation {
  const dx = (c.diagnosis ?? "").trim();
  const basis = (c.basis ?? "").trim();
  const hits: string[] = [];
  const missing: string[] = [];
  let score = 0;

  // 诊断方向词：AOSC 用胆道感染方向词；通用病例用档案 prelimDirection
  const dirKeys = prof ? prof.dx.prelimDirection : ["胆管炎", "胆道", "胆总管", "胆囊", "胆管"];
  const symptomKeys = prof ? prof.dx.basisSymptom : ["腹痛", "发热", "寒战", "黄疸", "三联征"];
  const examKeys = prof ? prof.dx.basisExam : ["Murphy", "墨菲", "压痛", "肌紧张", "反跳痛", "右上腹"];

  if (dx.length >= 4) score += 20; else missing.push("初步诊断未填写");
  if (has(dx, ...dirKeys)) { score += 30; hits.push("诊断方向与现有证据一致"); }
  else missing.push("诊断方向与现有证据的匹配度不足，请回到病史与查体发现重新梳理");
  if (basis.length >= 20) score += 20; else missing.push("诊断依据不足（需结合病史与查体，≥20 字）");
  if (has(basis, ...symptomKeys)) { score += 15; hits.push("依据引用症状学"); }
  if (has(basis, ...examKeys)) { score += 15; hits.push("依据引用查体发现"); }
  else missing.push("诊断依据未结合查体发现");

  score = Math.min(100, score);
  const pass = score >= 55;
  return {
    score, pass, hits, missing,
    comment: pass
      ? "初步诊断方向正确，依据涵盖症状与查体。请通过辅助检查进一步验证。"
      : `初步诊断已收到，但存在不足：${missing.slice(0, 3).join("；")}。`,
  };
}

// ---------- 四、明确诊断报告（检查后） ----------
export function validateConfirmedDiagnosis(c: Record<string, string>, prof?: SimProfile | null): ReportEvaluation {
  const dx = (c.diagnosis ?? "").trim();
  const severity = (c.severity ?? "").trim();
  const basis = (c.basis ?? "").trim();
  const all = `${dx}；${severity}；${basis}`;
  const hits: string[] = [];
  const missing: string[] = [];
  let score = 0;

  // 诊断评分关键词：AOSC 用 AOSC 满分/部分分档词；通用病例用档案 dx 九组词
  const fullKeys = prof ? prof.dx.confirmedFull : ["急性梗阻性化脓性胆管炎", "AOSC", "急性化脓性胆管炎", "重症急性胆管炎"];
  const partialKeys = prof ? prof.dx.confirmedPartial : ["胆管炎", "胆道感染"];
  const severityKeys = prof ? prof.dx.severityWords : ["重度", "重症", "休克", "Reynolds", "五联征", "脓毒性"];
  const labKeys = prof ? prof.dx.basisLab : ["白细胞", "WBC", "PCT", "降钙素", "培养", "CRP"];
  const imgKeys = prof ? prof.dx.basisImaging : ["MRCP", "CT", "超声", "扩张", "结石", "梗阻"];
  const canonical = prof ? prof.dx.canonicalName : "急性梗阻性化脓性胆管炎";

  if (has(dx, ...fullKeys)) {
    score += 40; hits.push(`明确诊断为${canonical}`);
  } else if (has(dx, ...partialKeys)) {
    score += 22; hits.push("诊断方向正确但未明确到具体诊断"); missing.push("诊断未完整涵盖本例核心病理，请对照证据链完善表述");
  } else missing.push("诊断与证据链指向的核心诊断不符，请重新整合实验室与影像证据");

  // 无严重度分级病例（dx.noSeverity，如消化性溃疡）：改考"并发症与病情评估"，分值不变；
  // dx.noComplicationEval 病例（如肠梗阻/胰腺癌）：连并发症评估一并移除——不展示、不考核、不记缺失
  if (prof?.dx.noSeverity && prof.dx.noComplicationEval) {
    // 本项整体移除
  } else if (prof?.dx.noSeverity) {
    if (has(all, ...severityKeys)) { score += 25; hits.push("并发症与病情评估"); }
    else missing.push("缺少并发症与病情评估（请评估出血量、循环状态、有无休克或其他并发症）");
  } else if (has(all, ...severityKeys)) { score += 25; hits.push("严重度分级"); }
  else missing.push("缺少严重度分级（请评估轻/中/重度及有无器官功能障碍）");

  if (basis.length >= 30) score += 15; else missing.push("诊断依据不充分（≥30 字）");
  if (has(basis, ...labKeys)) { score += 10; hits.push("依据引用实验室证据"); }
  if (has(basis, ...imgKeys)) { score += 10; hits.push("依据引用影像学证据"); }
  else missing.push("诊断依据未引用影像学证据");
  // 格式引导（软提示，不影响得分）：鉴别诊断与依据应分条表述，避免连续逗号堆叠
  if (/[^；;]{0,24}(，|,)[^；;]{0,24}(，|,)[^；;]{0,24}(，|,)/.test(basis)) {
    missing.push("表述格式建议：按「诊断：依据；诊断：依据」分条表述（中文分号分隔），避免连续逗号堆叠");
  }

  score = Math.min(100, score);
  const pass = score >= 55;
  return {
    score, pass, hits, missing,
    comment: pass
      ? "明确诊断成立，证据链涵盖实验室与影像学。请立即制定治疗方案，注意病因治疗的紧迫性。"
      : `诊断报告已收到，但存在不足：${missing.slice(0, 3).join("；")}。`,
  };
}

// ---------- 五、治疗方案评估（最多两轮） ----------
export const PLAN_GROUPS: { key: string; label: string; keys: string[] }[] = [
  { key: "monitor", label: "监护与通路", keys: ["监护", "吸氧", "静脉通路", "补液通路", "心电"] },
  { key: "fluid", label: "液体复苏", keys: ["补液", "输液", "液体复苏", "容量复苏", "晶体", "胶体", "扩容", "林格", "生理盐水", "平衡盐"] },
  { key: "antibiotic", label: "抗感染治疗", keys: ["抗生素", "抗菌", "抗感染", "哌拉西林", "头孢", "碳青霉烯", "美罗培南", "亚胺培南", "莫西沙星"] },
  { key: "drainage", label: "感染源控制", keys: ["ERCP", "引流", "PTCD", "PTBD", "ENBD", "内镜", "胆道减压", "手术"] },
  { key: "support", label: "支持治疗", keys: ["禁食", "胃肠减压", "电解质", "纠酸", "碳酸氢钠", "血管活性", "去甲肾上腺素", "多巴胺", "镇痛", "保肝"] },
];

export function evaluateTreatmentPlan(text: string, prof?: SimProfile | null): ReportEvaluation & { dangerous: boolean } {
  const t = text.trim();
  const hits: string[] = [];
  const missing: string[] = [];
  // 治疗分组：AOSC 用 PLAN_GROUPS（感染源控制五组）；通用病例用档案 planGroups（按各病例治疗原则）
  const groups = prof ? prof.planGroups : PLAN_GROUPS;
  for (const g of groups) {
    if (has(t, ...g.keys)) hits.push(g.label);
    else missing.push(g.label);
  }
  // 禁忌：AOSC 用吗啡（Oddi 括约肌痉挛）；通用病例用档案禁忌词
  const contraWords = prof ? prof.contraindicatedWords : ["吗啡"];
  const contraReason = prof ? prof.contraindicatedReason : "吗啡可致 Oddi 括约肌痉挛，严禁使用";
  const dangerous = has(t, ...contraWords);
  if (dangerous) missing.push(`方案中含禁忌（${contraReason}）`);
  if (t.length < 20) missing.push("方案内容过于简略");

  const total = groups.length;
  const score = Math.min(100, Math.round((hits.length / total) * 90) + (t.length >= 60 ? 10 : 0));
  const need = Math.max(1, prof?.planMinHits ?? (total - 1));
  const pass = hits.length >= need && !dangerous && t.length >= 20;
  return {
    score, pass, hits, missing, dangerous,
    comment: pass
      ? `治疗方案要素完整（覆盖 ${hits.length}/${total} 关键要素），立即执行并动态复评。`
      : `治疗方案不完善：缺少 ${missing.slice(0, 3).join("、")}。`,
  };
}

// 方案不完善/错误时的病情演化（确定性文案）
export function evolutionText(round: number, prof?: SimProfile | null): string {
  if (round <= 1) {
    if (prof) return `${prof.evolutionRound1}——请补充完善治疗方案后再次提交（第 2 次/共 2 次）。`;
    return "T+30min 复评：患者血压进一步下降至 78/46 mmHg，心率 134 次/分，尿量 <15 ml/h，烦躁加重。提示感染源未控制、复苏不充分——请补充完善治疗方案后再次提交（第 2 次/共 2 次）。";
  }
  return "第二次方案已提交。带教导师将按最终方案执行并观察病情转归。";
}

// ---------- 六、双通道桥接（报告文本 → 结构化记录/医嘱执行） ----------
// 学生端存在"叙述式报告"与"结构化表单/目录点选"双通道，而评分明细与安全红线
// 以结构化记录（DiagnosisRecord / s.treatments）为准。以下确定性函数把报告文本
// 桥接到结构化口径，保证"学生在报告里写了 = 系统认账"：

/** 诊断正确性判定关键词（AOSC）；通用病例用档案 dx 词表 */
export const AOSC_DX_KEYWORDS = ["梗阻性化脓性胆管炎", "AOSC", "急性胆管炎", "化脓性胆管炎", "Reynolds", "雷诺"];

/** 诊断正确性判定：AOSC 用胆道感染关键词；通用病例用档案诊断词（满分/部分分档 + 标准名） */
export function judgeDiagnosisCorrect(primary: string, prof?: SimProfile | null): boolean {
  const p = primary.toLowerCase();
  if (prof) {
    const words = [...prof.dx.confirmedFull, ...prof.dx.confirmedPartial, prof.dx.canonicalName];
    return words.some((k) => k && p.includes(k.toLowerCase()));
  }
  return AOSC_DX_KEYWORDS.some((k) => p.includes(k.toLowerCase()));
}

/** 从自由文本解析严重度分级（TG18 轻/中/重度及常见同义表述） */
export function parseSeverityText(text: string, prof?: SimProfile | null): "mild" | "moderate" | "severe" | "" {
  // 病例声明不做严重程度分级（dx.noSeverity，如消化性溃疡）：一律不解析
  if (prof?.dx.noSeverity) return "";
  const t = text.toLowerCase();
  // 先重后轻（"III 级"同时含罗马数字 I，顺序不可调换）
  if (/(重度|重症|危重|休克|reynolds|五联|脓毒性|grade\s*iii|iii\s*级|ⅲ|3\s*级|三级)/.test(t)) return "severe";
  if (/(中度|grade\s*ii|ii\s*级|ⅱ|2\s*级|二级)/.test(t)) return "moderate";
  if (/(轻度|轻症|grade\s*i|i\s*级|ⅰ|1\s*级|一级)/.test(t)) return "mild";
  if (prof && prof.dx.severityWords.some((w) => w && text.includes(w))) return "severe";
  return "";
}

// 否定语义护栏：关键词前 6 字内出现否定表述时视为"未正向提及"
// （如"暂不需要血管活性药"不应触发血管活性药执行；不含"需"避免误伤"必要时/如需要"）。
const NEGATION = /无需|不用|不宜|不应|暂不|暂缓|禁止|禁用|避免|排除|不需要|不考虑|[不未勿禁]/;

/** 关键词在文本中被正向提及（任一命中位置前无否定词） */
export function mentionedPositively(text: string, kw: string): boolean {
  let from = 0;
  for (;;) {
    const i = text.indexOf(kw, from);
    if (i < 0) return false;
    if (!NEGATION.test(text.slice(Math.max(0, i - 6), i))) return true;
    from = i + kw.length;
  }
}

/**
 * 治疗方案文本 → AOSC 治疗目录 id（书写即执行）。
 * 特异性优先（PTBD/EUS 优于 ERCP；指明抗菌药品种优于泛指），手术仅在无微创引流表述时兜底；
 * 禁忌项（吗啡）绝不从文本自动执行——方案评估的 dangerous 标记已强制返修。
 * 返回顺序即执行顺序：监护 → 液体复苏 → 血管活性 → 抗感染 → 感染源控制 → ICU 复评。
 */
export function matchPlanTreatments(text: string): string[] {
  const t = text.toUpperCase();
  const any = (...kws: string[]) => kws.some((k) => mentionedPositively(t, k.toUpperCase()));
  const ids: string[] = [];
  if (any("监护", "吸氧", "静脉通路", "补液通路", "心电")) ids.push("monitor_o2");
  if (any("补液", "输液", "液体复苏", "容量复苏", "液体治疗", "晶体", "胶体", "扩容", "林格", "生理盐水", "平衡盐")) ids.push("fluid_bolus");
  if (any("去甲肾上腺素", "去甲肾", "血管活性", "多巴胺", "升压药")) ids.push("norepinephrine");
  if (any("哌拉西林", "他唑巴坦", "碳青霉烯", "美罗培南", "亚胺培南", "莫西沙星")) ids.push("antibiotic_pt");
  else if (any("头孢哌酮", "舒巴坦", "头孢")) ids.push("antibiotic_cs");
  else if (any("抗生素", "抗菌", "抗感染")) ids.push("antibiotic_pt"); // 未指明品种时按含酶抑制剂方案执行
  // 感染源控制：微创引流优先；"T 管/开腹/胆总管切开"为手术信号
  const surgSignal = any("开腹", "胆总管切开", "T管", "T 管", "剖腹");
  const ptbd = any("PTBD", "PTCD", "经皮经肝");
  const eus = !ptbd && any("EUS");
  const ercp = !ptbd && !eus && (any("ERCP", "ENBD", "内镜", "胆道减压") || (!surgSignal && any("引流")));
  if (ptbd) ids.push("ptbd");
  else if (eus) ids.push("eus_bd");
  else if (ercp) ids.push("ercp");
  else if (surgSignal || any("手术")) ids.push("surgery");
  if (any("ICU", "重症监护", "重症医学")) ids.push("icu_reassess");
  return ids;
}

// ---------- 报告类型与环节的对应 ----------
export const REPORT_STAGE: Record<StageReportType, StageCode> = {
  inquiry_report: "inquiry",
  prelim_diagnosis: "exam",
  confirmed_diagnosis: "diagnosis",
  treatment_plan: "treatment",
};

export function validateReport(type: StageReportType, content: Record<string, string>, prof?: SimProfile | null): ReportEvaluation {
  switch (type) {
    case "inquiry_report": return validateInquiryReport(content, prof);
    case "prelim_diagnosis": return validatePrelimDiagnosis(content, prof);
    case "confirmed_diagnosis": return validateConfirmedDiagnosis(content, prof);
    case "treatment_plan": return evaluateTreatmentPlan(content.plan ?? "", prof);
  }
}
