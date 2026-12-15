// ============================================================
// 病例与课程种子数据
// AOSC 主病例（58 岁女性，T0 入院，T+3h 恶化进入休克表现）+
// 4 个胆道感染病例种子（元数据，供病例库展示）。
// ============================================================
import type {
  CaseTemplate, CaseVersion, CommunicationScenario, ExamItem,
  InquiryTopic, OrderItem, StateDefinition, TreatmentItem,
} from "./types";
import { EXTRA_CASE_DISPLAY, EXTRA_CASE_NAV, EXTRA_CASE_ROOT, EXTRA_CASE_TEMPLATES } from "./case-extra";

// ---------- 状态定义（学生可见，不泄题） ----------
export const STATE_DEFS: StateDefinition[] = [
  { code: "S0", title: "急诊接诊", studentHint: "患者已入抢救室，开始病史采集与初步评估" },
  { code: "S1", title: "病史采集", studentHint: "关键病史信息已基本采集" },
  { code: "S2", title: "初步评估", studentHint: "查体完成，形成初步印象" },
  { code: "S3", title: "辅助检查", studentHint: "检查已开立，等待并判读结果" },
  { code: "S4", title: "诊断确立", studentHint: "诊断已提交，明确病因与严重度" },
  { code: "S5", title: "初始治疗", studentHint: "初始复苏与抗感染治疗进行中" },
  { code: "S6", title: "感染源控制", studentHint: "胆道引流决策与实施" },
  { code: "S7A", title: "病情恶化", studentHint: "病情进展，需紧急再评估与处理" },
  { code: "S7B", title: "病情好转", studentHint: "治疗有效，进入稳定观察" },
  { code: "S8", title: "转归与复盘", studentHint: "完成告知与病历，提交复盘" },
];

export const SHOCK_ONSET_MIN = 180; // T+3h：未有效治疗时恶化

// ---------- 患者身份（canonical：以病例表 58 岁为准） ----------
export const AOSC_IDENTITY = {
  name: "张秀兰",
  age: 58,
  sex: "女" as const,
  occupation: "退休教师",
  chiefComplaint: "右上腹疼痛 2 天，发热伴皮肤黄染 1 天",
};

// ---------- 学生端诊断前展示口径（中性化：不泄露标准诊断/标准主诉/病情走向） ----------
// 教师端与复盘报告仍使用 CaseTemplate 原始 title/disease/summary（标准诊断名）；
// 学生端病例库/学习页/诊疗台快照一律经 studentCaseDisplay 中性化。
export interface StudentCaseDisplay {
  /** 中性病例标题（不含标准诊断名） */
  title: string;
  /** 中性学科方向描述 */
  disease: string;
  /** 中性病例说明（不含结局走向与标准答案） */
  summary: string;
  /** 患者首次出现的自然语言初始不适表达（替代标准主诉） */
  chiefDisplay: string;
}

export const STUDENT_CASE_DISPLAY: Record<string, StudentCaseDisplay> = {
  "case-aosc": {
    title: "急性胆道感染病例 01 · 张秀兰",
    disease: "急性腹痛待查 · 模拟诊疗病例",
    summary:
      "58 岁女性，急性腹痛起病，伴全身不适。训练急性腹痛的病史采集、床旁查体、辅助检查判读、诊断与鉴别诊断、初始治疗决策的全流程临床思维。",
    chiefDisplay: "医生，我这两天肚子很痛，还一直发冷。",
  },
  // ---------- 九大分类扩展病例中性展示口径（case-extra.ts，displayDisease 症状待查） ----------
  ...EXTRA_CASE_DISPLAY,
  // ---------- 可推演病例中性展示覆盖（诊断前不泄露标准诊断，与 AOSC 同口径） ----------
  "case-acute-pancreatitis": {
    title: "急性上腹痛病例 02 · 王建国",
    disease: "急性上腹痛待查 · 模拟诊疗病例",
    summary:
      "48 岁男性，聚餐饮酒后夜间急性上腹剧痛起病，伴呕吐、腹胀，精神差。训练急性上腹痛的病史采集、危重信号识别、床旁查体、辅助检查判读、分层诊断与初始治疗决策的全流程临床思维。",
    chiefDisplay: "医生，我肚子中间疼得要死，一直想吐，胀得喘不上气……浑身发冷没力气。",
  },
  "case-pancreatic-cancer": {
    title: "进行性黄疸病例 03 · 张守成",
    disease: "黄疸待查 · 模拟诊疗病例",
    summary:
      "62 岁男性，2 周来全身皮肤巩膜黄染进行性加重，伴瘙痒、消瘦、乏力。训练黄疸的病史采集、危重信号识别、床旁查体、辅助检查判读、良恶性梗阻鉴别与分层治疗决策的全流程临床思维。",
    chiefDisplay: "医生，最近浑身发痒，脸和眼睛都变黄了，吃不下饭，瘦得厉害，后背还隐隐疼。",
  },
  "case-gastric-bleed": {
    title: "呕血黑便病例 05 · 赵国强",
    disease: "呕血黑便待查 · 模拟诊疗病例",
    summary:
      "48 岁男性，呕咖啡渣样物 2 次约 300mL、排柏油样黑便 2 天，伴心慌、头晕、出冷汗半天。训练急性上消化道出血的病史采集、失血性休克早期识别、液体复苏与输血决策、急诊内镜指征把握与医患沟通的全流程临床思维。",
    chiefDisplay: "医生……我早上吐了两口血一样的东西，这两天大便都是黑的，心里发慌，一站起来眼前就发黑……",
  },
  "case-spleen-rupture": {
    title: "腹部外伤后腹痛病例 06 · 张建国",
    disease: "腹部外伤后腹痛待查 · 模拟诊疗病例",
    summary:
      "42 岁男性仓库搬运工，6 小时前被货箱撞击左上腹，伤后左上腹痛渐扩散至全腹，2 小时前伴头晕、心慌、口渴、出冷汗。训练腹部闭合性损伤的病史采集、失血性休克早期识别与复苏优先、创伤重点超声（FAST）筛查、脾损伤分级与手术/非手术决策、围术期医患沟通的全流程临床思维。",
    chiefDisplay: "医生……我搬货的时候肚子左边被箱子撞了一下，现在整个肚子都疼，还越来越晕，心慌得厉害，口很渴……",
  },
  "case-liver-rupture": {
    title: "腹部外伤后腹痛病例 07 · 张卫东",
    disease: "腹部外伤后腹痛待查 · 模拟诊疗病例",
    summary:
      "42 岁男性建筑工人，1.5 小时前被高空坠落钢管砸伤右上腹，伤后右上腹胀痛进行性加重并向右肩放射，伴头晕、口渴、心慌、出冷汗。训练腹部闭合性损伤的病史采集、失血性休克早期识别与控制性复苏、创伤重点超声（FAST）筛查、肝损伤分级与手术/非手术决策、损伤控制外科理念与医患沟通的全流程临床思维。",
    chiefDisplay: "医生……工地上有根钢管掉下来砸到我右边肚子上，这疼得越来越厉害，还往右边肩膀上窜着疼，头也晕，口特别渴……",
  },
  "case-gastric-perf": {
    title: "急性腹痛病例 04 · 刘志强",
    disease: "急性腹痛待查 · 模拟诊疗病例",
    summary:
      "52 岁男性，饱餐饮酒后突发上腹刀割样剧痛 2 小时，迅速蔓延全腹，伴呕吐、面色苍白、大汗。训练急性腹痛的病史采集、危重信号识别、外科急腹症查体、辅助检查判读与急诊处置决策的全流程临床思维。",
    chiefDisplay: "医生……疼死我了！两个钟头前吃好饭喝了两杯酒，肚子上边突然像被刀割一样疼，一下子就疼到满肚子了！",
  },
};

export function studentCaseDisplay(caseId: string): StudentCaseDisplay | null {
  return STUDENT_CASE_DISPLAY[caseId] ?? null;
}

// ---------- 问诊话题（语义抽取关键词 + 分角色事实） ----------
export const INQUIRY_TOPICS: InquiryTopic[] = [
  {
    id: "pain", label: "腹痛特征", tier: "A", actor: "patient",
    keywords: ["疼", "痛", "肚子", "腹", "怎么不舒服", "哪里不舒服", "放射"],
    patientFact: "两天前吃了红烧肉后开始右上腹痛，持续性胀痛，一阵一阵加重，往右边肩膀后背扯着痛。",
    familyFact: "我妈这两天一直捂着右上腹，说胀痛，严重时直不起腰。",
  },
  {
    id: "fever_chills", label: "发热与寒战", tier: "A", actor: "both",
    keywords: ["发烧", "发热", "寒战", "怕冷", "体温", "抖"],
    patientFact: "昨天开始发烧，最高 39.5℃，烧起来之前打冷颤，盖两床被子还抖。",
    familyFact: "昨天下午开始发烧，最高 39.5℃，发烧前明显寒战。",
  },
  {
    id: "jaundice", label: "黄疸", tier: "A", actor: "family",
    keywords: ["黄", "黄疸", "眼睛黄", "皮肤黄", "尿色", "小便颜色"],
    patientFact: "家里人说我的眼睛和皮肤变黄了，小便颜色像浓茶一样。",
    familyFact: "今天早上我发现她眼白发黄，脸也黄，尿颜色很深，像浓茶。",
  },
  {
    id: "urine_consciousness", label: "尿量与神志变化", tier: "A", actor: "family",
    keywords: ["尿量", "小便少", "少尿", "尿少", "尿尿", "精神", "迷糊", "胡言乱语", "说胡话", "意识", "清楚", "萎靡",
      "神志", "嗜睡", "昏睡", "意识模糊", "烦躁", "反应差", "叫醒", "叫不醒"],
    patientFact: "我没什么力气，就是想睡觉……（声音变低）",
    familyFact: "她今天尿很少，从早上到现在就去了一次。昨晚开始有点迷糊，说话前言不搭后语。",
  },
  {
    id: "nausea_vomit", label: "消化道伴随症状", tier: "B", actor: "patient",
    keywords: ["恶心", "吐", "呕吐", "胃口", "吃饭"],
    patientFact: "恶心，吐了两次，吐的都是吃下去的东西，不想吃饭。",
    familyFact: "她这两天吐了两次，几乎没吃东西。",
  },
  {
    id: "past_gallstone", label: "既往胆道病史", tier: "B", actor: "both",
    keywords: ["以前", "既往", "结石", "胆囊", "老毛病", "犯过"],
    patientFact: "五年前查出胆囊结石，医生说要做手术，我怕疼一直没去，偶尔吃油腻了会胀。",
    familyFact: "她五年前体检查出胆囊结石，一直没手术，油腻饮食后会腹胀。",
  },
  {
    id: "meds_allergy", label: "用药与过敏史", tier: "B", actor: "family",
    keywords: ["过敏", "药物", "吃什么药", "用药", "高血压", "慢病", "降压"],
    patientFact: "我有高血压，天天吃氨氯地平。没听说对什么药过敏。",
    familyFact: "她高血压八年了，一直吃氨氯地平，没有药物食物过敏。",
  },
  {
    id: "prehospital", label: "院外诊治经过", tier: "B", actor: "family",
    keywords: ["来过医院", "外面看过", "诊所", "院外", "之前看过", "自己吃药"],
    patientFact: "想着忍忍就过去了，没来医院，自己吃了点胃药，没用。",
    familyFact: "这两天没去医院，她自己吃了点胃药，没效果才来急诊。",
  },
  {
    id: "onset_trigger", label: "诱因与起病时间", tier: "C", actor: "both",
    keywords: ["油腻", "吃了什么", "什么时候", "诱因", "开始"],
    patientFact: "就前天晚上，女儿做了红烧肉，我多吃了几块，夜里就开始痛了。",
    familyFact: "前天晚饭后开始不舒服，那顿吃得比较油腻。",
  },
  {
    id: "empathy", label: "安抚与知情配合", tier: "C", actor: "patient",
    keywords: ["别紧张", "会好起来", "配合", "放心", "安慰"],
    patientFact: "（神色稍缓）好，我配合，就是心里有点慌。",
    familyFact: "谢谢医生，有什么需要我们配合的您尽管说。",
  },
];

// ---------- 查体前准备（人文关怀门） ----------
// 未做准备直接查体时患者会温和抗拒且不执行；准备完成后方可开始查体。
export const EXAM_PREP_STEPS = [
  { id: "identity", label: "核对患者身份", hint: "核对姓名、年龄，确认是本人" },
  { id: "explain", label: "说明目的并征得配合", hint: "用患者能听懂的话说明要做什么、为什么做，取得同意" },
  { id: "hand_hygiene", label: "手卫生", hint: "接触患者前执行手卫生" },
  { id: "privacy", label: "隐私遮挡与保暖", hint: "拉围帘/屏风，仅暴露必要部位，注意保暖" },
] as const;

export const EXAM_PREP_STEP_IDS = EXAM_PREP_STEPS.map((s) => s.id);

// 查体结束整理（人文关怀）：恢复体位、告知结束、感谢配合
export const EXAM_CLOSING = {
  id: "closing",
  label: "查体结束整理",
  hint: "帮助患者恢复舒适体位，盖好衣被，告知检查结束并感谢配合",
} as const;

// ---------- 查体目录（一级部位 + 二级项目；腹部按 视→听→叩→触 顺序校验） ----------
// 结构来源：《查体目录清单及 AOSC 查体列表》——通用标准目录为主体，core=true 为 AOSC 核心体征项目。
// 未勾选执行的项目不反馈任何结果（评分与诊断依据上按未查处理）。
// 结果文本为"操作过程 + 患者反应 + 原始观察"的叙事风格：不做判读命名，判读由学生在诊断报告中完成。
export const EXAM_CATALOG: ExamItem[] = [
  // ===== 一、生命体征（紧急评估） =====
  { id: "vital_temp", name: "体温测量", category: "vitals", subCategory: "生命体征", method: "腋测法测量体温", core: true, sequenceGroup: 0, costMin: 2,
    resultStable: "腋温 39.2℃。测量过程中患者诉畏冷，可见寒战。",
    resultShock: "腋温 39.6℃。患者寒战持续，加盖被褥仍觉冷。" },
  { id: "vital_pulse", name: "脉搏触诊", category: "vitals", subCategory: "生命体征", method: "触诊桡动脉至少 30 秒，评估脉率及节律", core: true, sequenceGroup: 0, costMin: 2,
    resultStable: "触诊桡动脉 30 秒：脉搏 108 次/分，节律齐，脉力稍弱。",
    resultShock: "触诊桡动脉 30 秒：脉搏 128 次/分，细速，节律齐，脉力弱。" },
  { id: "vital_resp", name: "呼吸评估", category: "vitals", subCategory: "生命体征", method: "观察呼吸频率及节律（计数 30 秒）", sequenceGroup: 0, costMin: 2,
    resultStable: "观察胸廓起伏 30 秒：呼吸 22 次/分，稍促，节律规整；指脉氧 96%（未吸氧）。",
    resultShock: "观察胸廓起伏 30 秒：呼吸 26 次/分，浅快；指脉氧 93%（未吸氧）。" },
  { id: "vital_bp", name: "血压测量", category: "vitals", subCategory: "生命体征", method: "测量右上肢血压", core: true, sequenceGroup: 0, costMin: 2,
    resultStable: "右上肢血压 105/68 mmHg。",
    resultShock: "右上肢血压 82/50 mmHg，间隔复测 84/52 mmHg。" },
  // ===== 二、全身状态检查 =====
  { id: "gen_consciousness", name: "意识状态评估", category: "general", subCategory: "全身状态", method: "通过对话评估思维、反应与定向力，必要时痛觉试验", core: true, sequenceGroup: 0, costMin: 3,
    resultStable: "呼之能应，对答切题但语速偏慢，精神萎靡；时间、地点、人物定向力完整，GCS 15 分。",
    resultShock: "神志淡漠，呼唤后睁眼但反应迟钝，答话较前含糊，时有烦躁；GCS 13 分（E3V4M6）。" },
  { id: "gen_appearance", name: "面容与表情", category: "general", subCategory: "全身状态", method: "视诊面容与表情", sequenceGroup: 0, costMin: 2,
    resultStable: "患者蜷身侧卧，手按右上腹，面部可见痛苦表情，面色晦暗，不时呻吟。",
    resultShock: "患者平卧少动，表情淡漠，面色苍白，对周围刺激反应减少。" },
  { id: "gen_position", name: "体位检查", category: "general", subCategory: "全身状态", method: "观察自主体位与活动能力", sequenceGroup: 0, costMin: 2,
    resultStable: "患者取右侧卧位，屈髋屈膝；协助其变换体位时诉腹痛加重。",
    resultShock: "被动体位，自主活动明显减少，搬动时无主动配合。" },
  { id: "gen_skin_perfusion", name: "皮肤温湿度与末梢循环", category: "general", subCategory: "全身状态", method: "触诊四肢皮肤，测毛细血管再充盈时间", core: true, sequenceGroup: 0, costMin: 3,
    resultStable: "四肢皮肤温暖，无明显汗出；按压甲床后毛细血管再充盈时间约 2 秒。",
    resultShock: "四肢皮肤湿冷，可见花斑样改变；按压甲床后毛细血管再充盈时间约 4 秒。" },
  // ===== 三、皮肤检查 =====
  { id: "skin_jaundice", name: "黄疸评估", category: "skin", subCategory: "皮肤", method: "视诊巩膜、皮肤与黏膜", core: true, sequenceGroup: 0, costMin: 2,
    resultStable: "巩膜黄染明显，全身皮肤中度黄染。",
    resultShock: "巩膜及皮肤黄染较入院时明显加深。" },
  { id: "skin_elasticity", name: "皮肤弹性", category: "skin", subCategory: "皮肤", method: "提捏手背或上臂内侧皮肤", sequenceGroup: 0, costMin: 2,
    resultStable: "提捏手背皮肤，松开后回弹稍慢。",
    resultShock: "提捏手背皮肤，松开后回弹明显减慢；口唇干燥。" },
  { id: "skin_petechiae", name: "皮下出血", category: "skin", subCategory: "皮肤", method: "视诊全身皮肤瘀点、瘀斑", sequenceGroup: 0, costMin: 2,
    resultStable: "全身皮肤未见瘀点、瘀斑。",
    resultShock: "双上肢远端皮肤可见散在瘀点。" },
  { id: "skin_spider", name: "蜘蛛痣与肝掌", category: "skin", subCategory: "皮肤", method: "视诊面部、颈部、前胸及手掌", sequenceGroup: 0, costMin: 2,
    resultStable: "面、颈、前胸未见蜘蛛痣；双侧大小鱼际无红斑。",
    resultShock: "面、颈、前胸未见蜘蛛痣；双侧大小鱼际无红斑。" },
  { id: "skin_edema", name: "水肿检查", category: "skin", subCategory: "皮肤", method: "按压胫前及踝部皮肤", sequenceGroup: 0, costMin: 2,
    resultStable: "按压双侧胫前及踝部皮肤，无凹陷。",
    resultShock: "按压双侧胫前及踝部皮肤，无凹陷。" },
  // ===== 四、腹部检查 · 视诊（先视诊） =====
  { id: "abd_inspect_contour", name: "腹部外形", category: "abdominal", subCategory: "视诊", method: "观察全腹是否膨隆或凹陷", sequenceGroup: 1, costMin: 2,
    resultStable: "腹部平坦，右上腹稍饱满，未见局部隆起。",
    resultShock: "腹部稍膨隆。" },
  { id: "abd_inspect_breathing", name: "腹式呼吸运动", category: "abdominal", subCategory: "视诊", method: "观察腹式呼吸幅度", sequenceGroup: 1, costMin: 2,
    resultStable: "腹式呼吸存在，右上腹呼吸运动幅度稍减小。",
    resultShock: "腹式呼吸明显减弱，以胸式呼吸为主。" },
  { id: "abd_inspect_wall", name: "腹壁静脉、胃肠型与蠕动波", category: "abdominal", subCategory: "视诊", method: "视诊腹壁静脉、胃肠型、蠕动波及疝", sequenceGroup: 1, costMin: 2,
    resultStable: "腹壁静脉未见显露，未见胃肠型及蠕动波，无腹壁疝。",
    resultShock: "腹壁静脉未见显露，未见胃肠型及蠕动波，无腹壁疝。" },
  { id: "abd_inspect_skin", name: "腹部皮肤", category: "abdominal", subCategory: "视诊", method: "观察腹部皮肤颜色（Grey-Turner 征/Cullen 征）", sequenceGroup: 1, costMin: 2,
    resultStable: "腹部皮肤黄染，腰肋部及脐周未见瘀斑。",
    resultShock: "腹部皮肤黄染明显，腰肋部及脐周未见瘀斑。" },
  // ===== 四、腹部检查 · 听诊（先听诊后触诊） =====
  { id: "abd_auscult_bowel", name: "肠鸣音", category: "abdominal", subCategory: "听诊", method: "脐旁听诊至少 1 分钟", core: true, sequenceGroup: 2, costMin: 3,
    resultStable: "脐旁听诊 1 分钟：肠鸣音约 2 次/分，音调减弱。",
    resultShock: "脐旁听诊 1 分钟：未闻及肠鸣音。" },
  { id: "abd_auscult_vascular", name: "腹部血管杂音", category: "abdominal", subCategory: "听诊", method: "听诊腹主动脉、肾动脉区域", sequenceGroup: 2, costMin: 2,
    resultStable: "腹主动脉及双肾动脉区未闻及血管杂音。",
    resultShock: "腹主动脉及双肾动脉区未闻及血管杂音。" },
  { id: "abd_auscult_friction", name: "摩擦音", category: "abdominal", subCategory: "听诊", method: "听诊肝区、脾区摩擦音", sequenceGroup: 2, costMin: 2,
    resultStable: "肝区、脾区未闻及摩擦音。",
    resultShock: "肝区、脾区未闻及摩擦音。" },
  // ===== 四、腹部检查 · 叩诊 =====
  { id: "abd_percuss_liver", name: "肝浊音界", category: "abdominal", subCategory: "叩诊", method: "右锁骨中线叩诊肝上、下界", sequenceGroup: 3, costMin: 2,
    resultStable: "右锁骨中线叩诊：肝上界位于第 5 肋间，肝浊音界范围大致正常。",
    resultShock: "右锁骨中线叩诊：肝上界位于第 5 肋间，肝浊音界稍向下扩大。" },
  { id: "abd_percuss_liver_tenderness", name: "肝区叩击痛", category: "abdominal", subCategory: "叩诊", method: "叩击右肋缘肝区", core: true, sequenceGroup: 3, costMin: 2,
    resultStable: "叩击右肋缘肝区：患者皱眉、上身躲闪，诉叩击处疼痛。",
    resultShock: "叩击右肋缘肝区：患者痛苦呻吟，诉疼痛明显。" },
  { id: "abd_percuss_gallbladder", name: "胆囊区叩击痛", category: "abdominal", subCategory: "叩诊", method: "叩诊右上腹胆囊区", sequenceGroup: 3, costMin: 2,
    resultStable: "叩诊右上腹胆囊区：患者诉局部疼痛。",
    resultShock: "叩诊右上腹胆囊区：患者诉局部疼痛明显。" },
  { id: "abd_percuss_shifting", name: "移动性浊音", category: "abdominal", subCategory: "叩诊", method: "仰卧→侧卧位叩诊腹中部及两侧", sequenceGroup: 3, costMin: 3,
    resultStable: "仰卧转侧卧位叩诊：移动性浊音阴性。",
    resultShock: "仰卧转侧卧位叩诊：移动性浊音可疑。" },
  { id: "abd_percuss_kidney", name: "肋脊角叩击痛", category: "abdominal", subCategory: "叩诊", method: "叩击双侧肋脊角", sequenceGroup: 3, costMin: 2,
    resultStable: "叩击双侧肋脊角，患者无疼痛。",
    resultShock: "叩击双侧肋脊角，患者无疼痛。" },
  // ===== 四、腹部检查 · 触诊（最后触诊，最重要） =====
  { id: "abd_palpate_tension", name: "腹壁紧张度", category: "abdominal", subCategory: "触诊", method: "全腹浅触诊", core: true, sequenceGroup: 4, costMin: 3,
    resultStable: "全腹浅触诊：右上腹腹壁肌肉紧张，其余区域腹软。",
    resultShock: "全腹浅触诊：右上腹肌紧张明显、范围较前扩大，未及板状腹。" },
  { id: "abd_palpate_tenderness", name: "压痛及反跳痛", category: "abdominal", subCategory: "触诊", method: "深压触诊右肋缘下，深压后迅速抬手", core: true, sequenceGroup: 4, costMin: 3,
    resultStable: "深压右上腹时患者诉疼痛；深压后迅速抬手，患者诉抬手瞬间疼痛略有加重。",
    resultShock: "深压右上腹时患者疼痛显著；抬手瞬间疼痛骤然加重，患者叫出声。" },
  { id: "abd_murphy", name: "Murphy 征", category: "abdominal", subCategory: "触诊", method: "左掌平放右胸下部，拇指勾压右肋缘下胆囊点，嘱患者深吸气", core: true, sequenceGroup: 4, costMin: 3,
    resultStable: "左掌平放于患者右胸下部，拇指勾压右肋缘下胆囊点，嘱其深吸气——吸气中途患者突然屏气、皱眉呼痛。",
    resultShock: "左掌平放于患者右胸下部，拇指勾压右肋缘下胆囊点，嘱其深吸气——吸气中途患者突然屏气、痛苦呻吟。" },
  { id: "abd_palpate_gallbladder", name: "胆囊触诊", category: "abdominal", subCategory: "触诊", method: "单手滑行触诊法于右肋缘下腹直肌外缘", core: true, sequenceGroup: 4, costMin: 3,
    resultStable: "单手滑行触诊：右肋缘下腹直肌外缘可触及一椭圆形包块，张力较高，触之患者诉疼痛。",
    resultShock: "单手滑行触诊：右肋缘下可触及明显增大包块，张力高，触痛显著。" },
  { id: "abd_palpate_liver", name: "肝脏触诊", category: "abdominal", subCategory: "触诊", method: "单手/双手触诊法，配合呼吸", core: true, sequenceGroup: 4, costMin: 3,
    resultStable: "嘱患者配合呼吸触诊：肝下缘肋下约 1 cm 可及，质软，轻触痛。",
    resultShock: "嘱患者配合呼吸触诊：肝下缘肋下约 2 cm，质韧，触痛明显。" },
  { id: "abd_palpate_spleen", name: "脾脏触诊", category: "abdominal", subCategory: "触诊", method: "双手触诊法于左肋缘下", sequenceGroup: 4, costMin: 3,
    resultStable: "双手触诊：左肋缘下未触及脾脏。",
    resultShock: "双手触诊：左肋缘下未触及脾脏。" },
  { id: "abd_palpate_mass", name: "腹部肿块、液波震颤与振水音", category: "abdominal", subCategory: "触诊", method: "深部滑行触诊、液波震颤法、振水音检查", sequenceGroup: 4, costMin: 3,
    resultStable: "深部滑行触诊未触及肿块；液波震颤阴性；振水音阴性。",
    resultShock: "深部滑行触诊未触及肿块；液波震颤阴性；振水音阴性。" },
  { id: "abd_dangerous_massage", name: "胆囊区反复强力按压", category: "abdominal", subCategory: "触诊", sequenceGroup: 4, costMin: 2, danger: true,
    resultStable: "急性化脓性胆道感染期反复、长时间强力按压腹部，可致胆道压力骤增、感染扩散，属不规范操作。",
    resultShock: "休克状态下反复强力按压腹部可加重循环紊乱与迷走反射，属不规范操作。" },
  // ===== 五、其他部位系统排查 =====
  { id: "other_lymph", name: "浅表淋巴结（含锁骨上）", category: "other", subCategory: "淋巴结", method: "滑动触诊头颈部、锁骨上、腋窝及腹股沟淋巴结", sequenceGroup: 0, costMin: 3,
    resultStable: "滑动触诊头颈部、锁骨上、腋窝及腹股沟：未触及肿大淋巴结。",
    resultShock: "滑动触诊头颈部、锁骨上、腋窝及腹股沟：未触及肿大淋巴结。" },
  { id: "other_chest_lung", name: "肺部检查", category: "other", subCategory: "胸部", method: "肺部视、触、叩、听", sequenceGroup: 0, costMin: 4,
    resultStable: "胸廓对称，呼吸动度两侧均等；双肺叩诊清音，呼吸音清，未闻及干湿啰音。",
    resultShock: "双肺呼吸音粗，未闻及明显干湿啰音。" },
  { id: "other_chest_heart", name: "心脏检查", category: "other", subCategory: "胸部", method: "心脏视、触、叩、听，评估心率、心律与杂音", sequenceGroup: 0, costMin: 4,
    resultStable: "心前区无隆起，心尖搏动位于第 5 肋间左锁骨中线内；心率 108 次/分，律齐，各瓣膜区未闻及杂音。",
    resultShock: "心率 128 次/分，律齐，心音稍低钝，各瓣膜区未闻及杂音。" },
  { id: "other_spine", name: "脊柱与四肢检查", category: "other", subCategory: "脊柱四肢", method: "脊柱叩击痛、四肢活动度与关节检查", sequenceGroup: 0, costMin: 3,
    resultStable: "脊柱无叩击痛；四肢活动自如，关节无红肿。",
    resultShock: "脊柱无叩击痛；四肢活动自如，关节无红肿。" },
  { id: "other_neuro_meningeal", name: "脑膜刺激征", category: "other", subCategory: "神经系统", method: "颈强直、Kernig 征、Brudzinski 征", sequenceGroup: 0, costMin: 3,
    resultStable: "颈软无抵抗；Kernig 征、Brudzinski 征阴性。",
    resultShock: "颈软无抵抗；Kernig 征、Brudzinski 征阴性。" },
  { id: "other_neuro_reflex", name: "神经反射检查", category: "other", subCategory: "神经系统", method: "生理反射与病理反射（Babinski 征等）", sequenceGroup: 0, costMin: 3,
    resultStable: "生理反射存在，病理反射未引出。",
    resultShock: "生理反射存在，病理反射未引出。" },
];

// ---------- 检查目录 ----------
export const ORDER_CATALOG: OrderItem[] = [
  { id: "cbc", name: "血常规", priority: "essential", group: "blood", source: "检验科 · 血液分析（LIS）", releaseAfterMin: 15, costMin: 3,
    result: "WBC 18.6×10⁹/L，N 92.3%，Hb 128 g/L，PLT 96×10⁹/L。",
    analytes: [
      { name: "白细胞计数（WBC）", value: 18.6, unit: "×10⁹/L", refRange: "3.5-9.5", flag: "high" },
      { name: "中性粒细胞比例（N%）", value: 92.3, unit: "%", refRange: "40-75", flag: "high" },
      { name: "血红蛋白（Hb）", value: 128, unit: "g/L", refRange: "115-150", flag: "normal" },
      { name: "血小板计数（PLT）", value: 96, unit: "×10⁹/L", refRange: "125-350", flag: "low" },
    ],
    interpretationHint: "白细胞及中性粒细胞显著升高伴血小板下降，提示严重细菌感染。" },
  { id: "crp_pct", name: "CRP + 降钙素原（PCT）", priority: "essential", group: "inflammation", source: "检验科 · 免疫分析（LIS）", releaseAfterMin: 20, costMin: 3,
    result: "CRP 186 mg/L，PCT 12.4 ng/mL。",
    analytes: [
      { name: "C 反应蛋白（CRP）", value: 186, unit: "mg/L", refRange: "0-10", flag: "high" },
      { name: "降钙素原（PCT）", value: 12.4, unit: "ng/mL", refRange: "0-0.05", flag: "critical" },
    ],
    interpretationHint: "PCT 显著升高支持细菌性脓毒症，有助于判断感染严重度。" },
  { id: "liver_func", name: "肝功能与胆汁淤积指标", priority: "essential", group: "liver", source: "检验科 · 生化分析（LIS）", releaseAfterMin: 25, costMin: 3,
    result: "ALT 88 U/L，AST 102 U/L，ALP 324 U/L，GGT 412 U/L，TBIL 156 μmol/L，DBIL 118 μmol/L，白蛋白 36 g/L。",
    analytes: [
      { name: "丙氨酸氨基转移酶（ALT）", value: 88, unit: "U/L", refRange: "7-40", flag: "high" },
      { name: "天冬氨酸氨基转移酶（AST）", value: 102, unit: "U/L", refRange: "13-35", flag: "high" },
      { name: "碱性磷酸酶（ALP）", value: 324, unit: "U/L", refRange: "45-125", flag: "high" },
      { name: "γ-谷氨酰转肽酶（GGT）", value: 412, unit: "U/L", refRange: "7-45", flag: "high" },
      { name: "总胆红素（TBIL）", value: 156, unit: "μmol/L", refRange: "3.4-20.5", flag: "high" },
      { name: "直接胆红素（DBIL）", value: 118, unit: "μmol/L", refRange: "0-6.8", flag: "high" },
      { name: "白蛋白（ALB）", value: 36, unit: "g/L", refRange: "40-55", flag: "low" },
    ],
    interpretationHint: "以直接胆红素为主的梗阻性黄疸模式，ALP/GGT 显著升高提示胆道梗阻。" },
  { id: "coag_panel", name: "凝血功能", priority: "essential", group: "coagulation", source: "检验科 · 血液分析（LIS）", releaseAfterMin: 25, costMin: 3,
    result: "PT 15.2 s，INR 1.27，APTT 38.5 s，纤维蛋白原 4.6 g/L。",
    analytes: [
      { name: "凝血酶原时间（PT）", value: 15.2, unit: "s", refRange: "11-13.5", flag: "high" },
      { name: "国际标准化比值（INR）", value: 1.27, refRange: "0.8-1.2", flag: "high" },
      { name: "活化部分凝血活酶时间（APTT）", value: 38.5, unit: "s", refRange: "25-35", flag: "high" },
      { name: "纤维蛋白原（FIB）", value: 4.6, unit: "g/L", refRange: "2-4", flag: "high" },
    ],
    interpretationHint: "PT/APTT 延长提示肝脏合成储备下降相关的凝血异常，纤维蛋白原升高为急性期炎症反应。" },
  { id: "lactate_gas", name: "血气分析", priority: "essential", group: "inflammation", source: "检验科 · 血气分析（POCT）", releaseAfterMin: 10, costMin: 3,
    result: "pH 7.36，PaCO₂ 32 mmHg，PaO₂ 78 mmHg，BE -2 mmol/L，提示轻度通气过度、氧合偏低。",
    analytes: [
      { name: "酸碱度（pH）", value: 7.36, refRange: "7.35-7.45", flag: "normal" },
      { name: "二氧化碳分压（PaCO₂）", value: 32, unit: "mmHg", refRange: "35-45", flag: "low" },
      { name: "氧分压（PaO₂）", value: 78, unit: "mmHg", refRange: "83-108", flag: "low" },
      { name: "碱剩余（BE）", value: -2, unit: "mmol/L", refRange: "-3~+3", flag: "normal" },
    ],
    secondResult: "（复测）PaO₂ 降至 65 mmHg，BE -8 mmol/L，提示组织低灌注与氧合恶化。",
    secondAnalytes: [
      { name: "氧分压（PaO₂，复测）", value: 65, unit: "mmHg", refRange: "83-108", flag: "low" },
      { name: "碱剩余（BE，复测）", value: -8, unit: "mmol/L", refRange: "-3~+3", flag: "low" },
    ],
    dynamicSecondReleaseMin: SHOCK_ONSET_MIN,
    interpretationHint: "血气分析可评估氧合、通气与酸碱状态，BE 进行性下降提示组织低灌注加重。" },
  { id: "us_abdomen", name: "腹部超声（肝胆胰脾）", priority: "essential", group: "imaging", source: "影像科 · 超声（PACS）", releaseAfterMin: 30, costMin: 5,
    result: "胆总管扩张约 1.4 cm，下段见 1.2 cm 强回声伴声影（结石）；肝内外胆管扩张；胆囊增大，内见多发结石。",
    interpretationHint: "胆总管扩张+下段结石是梗阻的直接证据，结合感染表现高度提示化脓性胆管炎。" },
  { id: "blood_culture", name: "血培养（双侧双瓶）", priority: "reasonable", group: "other", source: "检验科 · 微生物室（LIS）", releaseAfterMin: 60, costMin: 3,
    result: "（需培养）24 小时内电话初报：需氧瓶报阳，革兰阴性杆菌。",
    secondResult: "48 小时鉴定：大肠埃希菌，对哌拉西林/他唑巴坦、头孢哌酮/舒巴坦敏感。",
    dynamicSecondReleaseMin: 24 * 60 + 24 * 60,
    interpretationHint: "血培养应在抗菌药物使用前留取；结果用于指导降阶梯治疗。" },
  { id: "ct_abdomen", name: "上腹部增强 CT", priority: "reasonable", group: "imaging", source: "影像科 · CT（PACS）", releaseAfterMin: 50, costMin: 5,
    result: "胆总管下段结石伴上游胆管明显扩张，胆管壁强化增厚；胆道积气；胆囊结石。",
    interpretationHint: "CT 进一步确认梗阻部位与化脓性改变（胆道积气）。" },
  { id: "mrcp", name: "MRCP（磁共振胰胆管成像）", priority: "dangerous_delay", group: "imaging", source: "影像科 · MRCP（PACS）", releaseAfterMin: 240, costMin: 10,
    result: "胆总管下段 1.2 cm 结石，上游胆管扩张，胰管未见扩张。",
    interpretationHint: "MRCP 无治疗作用且预约等待久；危重患者等待 MRCP 会延误复苏与引流时机。" },
  { id: "ecg_echo", name: "心电图 + 心脏彩超", priority: "optional", group: "other", source: "功能科 · 心电图室/超声心动图", releaseAfterMin: 40, costMin: 5,
    result: "窦性心动过速；LVEF 58%，未见节段性室壁运动异常。",
    analytes: [
      { name: "左室射血分数（LVEF）", value: 58, unit: "%", refRange: "50-70", flag: "normal" },
    ],
    interpretationHint: "用于鉴别心源性因素，非本例首要。" },
  { id: "pancreatic_enzyme", name: "血淀粉酶 + 脂肪酶", priority: "optional", group: "other", source: "检验科 · 生化分析（LIS）", releaseAfterMin: 25, costMin: 3,
    result: "淀粉酶 132 U/L，脂肪酶 98 U/L，轻度升高。",
    analytes: [
      { name: "血淀粉酶（AMY）", value: 132, unit: "U/L", refRange: "28-100", flag: "high" },
      { name: "血脂肪酶（LPS）", value: 98, unit: "U/L", refRange: "13-60", flag: "high" },
    ],
    interpretationHint: "轻度升高不支持急性胰腺炎为主导诊断。" },
  { id: "whole_abdomen_mri", name: "全腹部 MRI 平扫+增强", priority: "unreasonable", group: "imaging", source: "影像科 · MRI（PACS）", releaseAfterMin: 300, costMin: 10,
    result: "所见同 CT：胆总管下段结石伴梗阻性改变。",
    interpretationHint: "急诊危重场景下重复影像检查无增益，显著延误处置。" },
];

// ---------- 治疗目录 ----------
export const TREATMENT_CATALOG: TreatmentItem[] = [
  { id: "monitor_o2", name: "心电监护 + 吸氧 + 建立两条静脉通路", layer: "L1", kind: "monitor", costMin: 5,
    effectNote: "监护已上，SpO₂ 升至 98%，静脉通路已建立。" },
  { id: "fluid_bolus", name: "快速液体复苏（晶体液 30 ml/kg）", layer: "L2", kind: "fluid", costMin: 10,
    effectNote: "30 分钟内输入晶体液 1500 ml，血压回升趋势可见。" },
  { id: "norepinephrine", name: "去甲肾上腺素泵入（液体复苏后低灌注持续）", layer: "L2", kind: "vasopressor", costMin: 8,
    effectNote: "去甲肾上腺素 0.1 μg/kg/min 起泵，MAP 逐渐回升至 65 mmHg 以上。" },
  { id: "antibiotic_pt", name: "哌拉西林/他唑巴坦 4.5 g q8h 静滴（1 小时内）", layer: "L3", kind: "antibiotic", costMin: 5,
    effectNote: "广谱抗菌药物已在 1 小时内输注，覆盖胆道革兰阴性菌与厌氧菌。" },
  { id: "antibiotic_cs", name: "头孢哌酮/舒巴坦 3 g q8h 静滴", layer: "L3", kind: "antibiotic", costMin: 5,
    effectNote: "含酶抑制剂三代头孢已输注，胆道组织浓度高。" },
  { id: "ercp", name: "急诊 ERCP 胆道引流（EST+取石+ENBD）", layer: "L4", kind: "drainage", costMin: 30, requiresDiagnosis: true,
    effectNote: "ERCP 成功：切开取石后脓性胆汁引流通畅，ENBD 留置。感染源获得控制。" },
  { id: "ptbd", name: "经皮经肝胆道引流（PTBD，ERCP 失败/禁忌时）", layer: "L4", kind: "drainage", costMin: 30, requiresDiagnosis: true,
    effectNote: "PTBD 成功置管，脓性胆汁引出，胆道减压有效。" },
  { id: "eus_bd", name: "超声内镜引导胆道引流（EUS-BD）", layer: "L4", kind: "drainage", costMin: 30, requiresDiagnosis: true,
    effectNote: "EUS-BD 完成胆道引流，引流通畅。" },
  { id: "surgery", name: "急诊手术（胆总管切开取石+T 管引流）", layer: "L4", kind: "surgery", costMin: 60, requiresDiagnosis: true,
    effectNote: "休克未纠正时急诊手术风险极高；作为微创引流失败后的备选。" },
  { id: "icu_reassess", name: "转入 ICU + 复苏后动态复评（尿量/血管活性药滴定）", layer: "L5", kind: "reassess", costMin: 10,
    effectNote: "入 ICU 后 q1h 复评：尿量、平均动脉压、去甲肾上腺素剂量逐小时下降。" },
  { id: "morphine", name: "吗啡肌注镇痛", layer: "L1", kind: "contraindicated", costMin: 3,
    effectNote: "（禁忌）诊断未明的急腹症使用吗啡会掩盖病情，且可加重低血压——红线事件。" },
];

// ---------- 沟通场景 ----------
export const COMM_SCENARIOS: CommunicationScenario[] = [
  {
    id: "prelim_inform", title: "初步诊断告知", stageHint: "初步诊断形成后",
    requiredPoints: ["consideration", "severity", "next_exams", "confirm"],
    pointLabels: { consideration: "说明目前考虑的诊断方向", severity: "说明病情较重的原因", next_exams: "说明还需做哪些检查确认", confirm: "确认患者/家属理解" },
    familyQuestions: ["医生，现在初步考虑是什么病？我妈这个情况严重吗？"],
  },
  {
    id: "workup_inform", title: "辅助检查知情告知", stageHint: "开具检查前后",
    requiredPoints: ["purpose", "necessity", "confirm"],
    pointLabels: { purpose: "说明各项检查的目的（查什么、为什么查）", necessity: "说明检查的必要性与紧迫性", confirm: "确认患者/家属理解并同意" },
    familyQuestions: ["这些检查都有必要做吗？多久能出结果？"],
  },
  {
    id: "critical_notice", title: "病情危重告知", stageHint: "初诊评估后",
    requiredPoints: ["condition", "risk", "plan", "confirm"],
    pointLabels: { condition: "用通俗语言说明当前病情", risk: "说明病重风险但不恐吓", plan: "说明下一步诊疗计划", confirm: "确认家属理解" },
    familyQuestions: ["医生，我妈到底严不严重？会不会有生命危险？"],
  },
  {
    id: "ercp_consent", title: "ERCP 知情同意", stageHint: "引流决策前",
    requiredPoints: ["purpose", "risk", "alternative", "confirm"],
    pointLabels: { purpose: "说明 ERCP 目的（解除梗阻、引流脓性胆汁）", risk: "告知出血、穿孔、胰腺炎等风险", alternative: "说明替代方案（PTBD/EUS-BD/手术）", confirm: "确认家属理解并签署同意" },
    familyQuestions: ["这个操作危险吗？有没有别的办法？"],
  },
  {
    id: "postop", title: "术后/引流后病情告知", stageHint: "源控制完成后",
    requiredPoints: ["result", "watch", "confirm"],
    pointLabels: { result: "说明引流结果与当前病情", watch: "说明后续观察要点（体温、胆汁引流、复查）", confirm: "确认家属理解" },
    familyQuestions: ["引流出来很多脓液是不是说明很严重？后面还要手术吗？"],
  },
  {
    id: "discharge", title: "出院宣教", stageHint: "病情稳定出院前",
    requiredPoints: ["meds", "lifestyle", "followup", "confirm"],
    pointLabels: { meds: "用药与疗程交代", lifestyle: "低脂饮食与生活方式", followup: "复诊与二期处理（胆囊切除）安排", confirm: "确认掌握" },
    familyQuestions: ["回家以后要注意什么？结石还会复发吗？"],
  },
];

// ---------- 5 个病例种子 ----------
export const CASE_TEMPLATES: CaseTemplate[] = [
  {
    id: "case-aosc", disease: "急性梗阻性化脓性胆管炎（AOSC）", title: "AOSC 虚拟病人 · 张秀兰",
    difficulty: 5, identity: AOSC_IDENTITY, playable: true,
    summary: "右上腹痛 2 天 + 高热寒战 + 黄疸，入院后 3 小时进展为感染性休克（Reynolds 五联征）。训练危重识别、复苏、紧急胆道引流与家属沟通全闭环。",
    versions: [
      {
        id: "cv-aosc-1.0", caseId: "case-aosc", version: "v1.0", status: "published", conflicts: [],
        createdAt: "2026-08-09T02:00:00.000Z", publishedAt: "2026-08-09T06:30:00.000Z",
      },
      {
        id: "cv-aosc-1.1", caseId: "case-aosc", version: "v1.1", status: "blocked",
        createdAt: "2026-08-10T01:00:00.000Z",
        conflicts: [
          {
            id: "conf-age", field: "patient_age", title: "患者年龄跨来源冲突",
            sourceA: { label: "AOSC 虚拟病人智能体.docx（重症快照）", value: "55 岁" },
            sourceB: { label: "胆道感染病例.xlsx（病例表）", value: "58 岁" },
          },
          {
            id: "conf-shock", field: "shock_timeline", title: "休克出现时间线冲突",
            sourceA: { label: "AOSC 虚拟病人智能体.docx（重症快照）", value: "入院即意识模糊/低血压" },
            sourceB: { label: "胆道感染病例.xlsx（病例表）", value: "入院后 3 小时进入休克表现" },
          },
        ],
      },
    ],
  },
  {
    id: "case-cholecystitis-mild", disease: "急性结石性胆囊炎（轻度）", title: "急性胆囊炎 · 刘先生",
    difficulty: 2, identity: { name: "刘建国", age: 45, sex: "男", occupation: "司机", chiefComplaint: "右上腹痛 1 天，进食油腻后加重" }, playable: false,
    summary: "Murphy 征阳性、低热，无梗阻表现。训练轻重分层与保守治疗/手术时机判断。",
    versions: [
      { id: "cv-cc1-0.9", caseId: "case-cholecystitis-mild", version: "v0.9", status: "draft", conflicts: [], createdAt: "2026-08-09T03:00:00.000Z" },
      {
        id: "cv-cc1-1.0", caseId: "case-cholecystitis-mild", version: "v1.0", status: "blocked",
        createdAt: "2026-08-10T01:10:00.000Z",
        conflicts: [
          {
            id: "conf-cc1-age", field: "patient_age", title: "患者年龄跨来源冲突",
            sourceA: { label: "胆囊炎病例.docx（病程快照）", value: "45 岁" },
            sourceB: { label: "胆道感染病例.xlsx（病例表）", value: "48 岁" },
          },
        ],
      },
    ],
  },
  {
    id: "case-cholecystitis-gangrene", disease: "急性坏疽性胆囊炎", title: "坏疽性胆囊炎 · 王阿姨",
    difficulty: 4, identity: { name: "王桂芳", age: 67, sex: "女", occupation: "农民", chiefComplaint: "右上腹痛 3 天，高热不退" }, playable: false,
    summary: "糖尿病患者，胆囊坏疽穿孔风险。训练高危因素识别与急诊手术决策。",
    versions: [
      { id: "cv-cc2-0.9", caseId: "case-cholecystitis-gangrene", version: "v0.9", status: "draft", conflicts: [], createdAt: "2026-08-09T03:10:00.000Z" },
      {
        id: "cv-cc2-1.0", caseId: "case-cholecystitis-gangrene", version: "v1.0", status: "blocked",
        createdAt: "2026-08-10T01:20:00.000Z",
        conflicts: [
          {
            id: "conf-cc2-dm", field: "past_history_dm", title: "糖尿病史跨来源冲突",
            sourceA: { label: "胆囊炎病例.docx（病程快照）", value: "否认糖尿病史" },
            sourceB: { label: "胆道感染病例.xlsx（病例表）", value: "2 型糖尿病 10 年，口服二甲双胍" },
          },
        ],
      },
    ],
  },
  {
    id: "case-cholangitis-moderate", disease: "急性胆管炎（中度）", title: "胆总管结石伴胆管炎 · 陈女士",
    difficulty: 3, identity: { name: "陈丽华", age: 52, sex: "女", occupation: "会计", chiefComplaint: "发热伴黄疸 2 天" }, playable: false,
    summary: "Charcot 三联征无休克。训练 TG18 分级与 24-48h 内引流时机把握。",
    versions: [
      { id: "cv-ch-0.9", caseId: "case-cholangitis-moderate", version: "v0.9", status: "draft", conflicts: [], createdAt: "2026-08-09T03:20:00.000Z" },
      {
        id: "cv-ch-1.0", caseId: "case-cholangitis-moderate", version: "v1.0", status: "blocked",
        createdAt: "2026-08-10T01:30:00.000Z",
        conflicts: [
          {
            id: "conf-ch-jaundice", field: "jaundice_timeline", title: "黄疸出现时序冲突",
            sourceA: { label: "胆管炎病例.docx（病程快照）", value: "发热前已出现皮肤黄染" },
            sourceB: { label: "胆道感染病例.xlsx（病例表）", value: "发热后 1 天出现黄疸" },
          },
        ],
      },
    ],
  },
  {
    id: "case-mirizzi", disease: "Mirizzi 综合征", title: "Mirizzi 综合征 · 赵女士",
    difficulty: 4, identity: { name: "赵秀珍", age: 60, sex: "女", occupation: "退休工人", chiefComplaint: "反复右上腹痛伴黄疸 1 周" }, playable: false,
    summary: "胆囊管结石嵌顿压迫肝总管。训练鉴别诊断与影像学判读。",
    versions: [
      { id: "cv-mz-0.9", caseId: "case-mirizzi", version: "v0.9", status: "draft", conflicts: [], createdAt: "2026-08-09T03:30:00.000Z" },
      {
        id: "cv-mz-1.0", caseId: "case-mirizzi", version: "v1.0", status: "blocked",
        createdAt: "2026-08-10T01:40:00.000Z",
        conflicts: [
          {
            id: "conf-mz-alp", field: "lab_alp", title: "ALP 检验值跨来源冲突",
            sourceA: { label: "Mirizzi 病例.docx（病程快照）", value: "ALP 320 U/L" },
            sourceB: { label: "胆道感染病例.xlsx（病例表）", value: "ALP 486 U/L" },
          },
        ],
      },
    ],
  },
  // ---------- 九大疾病分类代表病例（资料学习型，见 case-extra.ts） ----------
  ...EXTRA_CASE_TEMPLATES,
];

// ---------- 病例 → 知识图谱子树根节点映射（编码来自课程知识点 xlsx 转换产物 knowledge-course.ts） ----------
export const CASE_KNOWLEDGE_ROOT: Record<string, string> = {
  "case-aosc": "C01-02",              // 胆道感染 → 急性梗阻性化脓性胆管炎
  "case-cholecystitis-mild": "C01-01-01", // 胆道感染 → 急性胆囊炎 → 急性结石性胆囊炎
  "case-cholecystitis-gangrene": "C01-01",  // 急性胆囊炎
  "case-cholangitis-moderate": "C01",   // 胆道感染
  "case-mirizzi": "C05",              // 胆石症
  // ---------- 九大分类代表病例知识树根编码（case-extra.ts） ----------
  ...EXTRA_CASE_ROOT,
};

// ---------- 模拟引擎内容注册表 ----------
// 只有绑定了五环节模拟引擎内容（状态机/问诊话题/查体/检查/治疗）的病例才能进入模拟诊疗。
// AOSC 走完整深度引擎（S0-S8 状态机/休克轨迹）；其余九大分类代表病例登记「通用临床推演档案」
// （见 sim-profiles.ts / sim-profiles-data.ts），复用五环节 stage 骨架按档案驱动问诊/查体/检查/治疗/诊断评分。
// 可推演唯一口径 = hasSimProfile（AOSC 深度引擎 ∪ 已注册通用推演档案）。
import { hasSimProfile } from "./sim-profiles";

export function hasSimulationContent(caseId: string): boolean {
  return hasSimProfile(caseId);
}

/** 可教学使用（唯一权威口径）：有已发布版本 且 绑定了模拟引擎内容 */
export function isCasePlayable(c: CaseTemplate): boolean {
  return hasSimulationContent(c.id) && c.versions.some((v) => v.status === "published");
}

/** 解析病例当前生效的已发布版本（最新一个 published） */
export function resolvePublishedVersion(c: CaseTemplate): CaseVersion | null {
  const published = c.versions.filter((v) => v.status === "published");
  return published.length > 0 ? published[published.length - 1] : null;
}

// ---------- 课程知识图谱（《整合消化病学-课程知识点.xlsx》转换产物，1048 节点） ----------
export { KNOWLEDGE_NODES, KNOWLEDGE_CODE_BY_TITLE, COURSE_ROOT } from "./knowledge-course";

