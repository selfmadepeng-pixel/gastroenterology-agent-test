// 当前任务相关的结构化快捷提问（3-5 项）
// 按环节从未问话题实时推导，点击即作为真实问诊语句发送。
import type { Snapshot } from "./types";

const TOPIC_QUESTION: Record<string, string> = {
  pain: "请描述一下腹痛：具体在什么部位？是持续疼还是一阵阵加重？",
  fever_chills: "有没有发热和寒战？最高体温多少度？",
  jaundice: "眼睛或皮肤有没有发黄？什么时候开始的？小便颜色深不深？",
  urine_consciousness: "最近尿量有没有减少？人有没有犯迷糊、精神变差？",
  nausea_vomit: "有没有恶心、呕吐？吃得下东西吗？",
  past_gallstone: "以前有没有胆结石或胆道方面的老毛病？做过手术吗？",
  meds_allergy: "平时长期在吃什么药？有没有药物过敏？",
  prehospital: "来医院之前在别处看过吗？用过什么药？",
  onset_trigger: "这次发病前有没有吃油腻食物或劳累？什么时候开始的？",
  empathy: "我们会全力帮您，有任何不舒服随时告诉我。",
};

// 话题优先级：A 类优先，B 类其次
const TIER_ORDER = [
  "pain", "fever_chills", "jaundice", "urine_consciousness",
  "nausea_vomit", "past_gallstone", "meds_allergy", "prehospital",
  "onset_trigger", "empathy",
];

export function quickQuestionsFor(s: Snapshot): string[] {
  switch (s.stage) {
    case "inquiry": {
      // 病例档案自定义快捷提问（通用推演病例）：按未问话题实时过滤后取前 5
      if (s.quickInquiry && s.quickInquiry.length > 0) {
        return s.quickInquiry
          .filter((q) => !s.askedTopics.includes(q.topicId))
          .slice(0, 5)
          .map((q) => q.question);
      }
      const unasked = TIER_ORDER.filter((id) => !s.askedTopics.includes(id));
      return unasked.slice(0, 5).map((id) => TOPIC_QUESTION[id]).filter(Boolean);
    }
    case "exam":
      return [
        "我们要为您做一些身体检查，请您配合，有不舒服随时告诉我。",
        "您现在最难受的是哪里？大概有几分（0-10 分）？",
        "有没有觉得心慌、气短或者头晕？",
      ];
    case "workup":
      return [
        "接下来需要抽血和做影像检查来明确病情，请您配合。",
        "打针或抽血有没有不舒服的地方？",
      ];
    case "diagnosis":
      return [
        "根据目前的检查结果，我们需要尽快针对性治疗，我会向您详细说明。",
        "您和家属对病情有什么想了解的吗？",
      ];
    case "treatment":
      return [
        "我们现在开始针对性治疗，过程中有任何不适请马上告诉我。",
        "您现在感觉怎么样？有没有哪里不舒服加重了？",
        "后续可能还需要进一步处理（如手术、引流等），我会先向您和家属说明。",
      ];
    case "done":
      return [];
  }
}
