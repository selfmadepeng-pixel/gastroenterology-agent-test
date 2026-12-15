// 问诊话题的展示元数据（仅 id/label/tier，不含患者事实文本，安全下发前端）
// 与 domain/case-data.ts 的 INQUIRY_TOPICS 对齐，仅用于证据板与完成度展示。
export const TOPIC_LABELS: Record<string, { label: string; tier: "A" | "B" | "C" }> = {
  pain: { label: "腹痛特征", tier: "A" },
  fever_chills: { label: "发热与寒战", tier: "A" },
  jaundice: { label: "黄疸", tier: "A" },
  urine_consciousness: { label: "尿量与神志变化", tier: "A" },
  nausea_vomit: { label: "消化道伴随症状", tier: "B" },
  past_gallstone: { label: "既往胆道病史", tier: "B" },
  meds_allergy: { label: "用药与过敏史", tier: "B" },
  prehospital: { label: "院外诊治经过", tier: "B" },
  onset_trigger: { label: "诱因与起病时间", tier: "C" },
  empathy: { label: "安抚与知情配合", tier: "C" },
};
