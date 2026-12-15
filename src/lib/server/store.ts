// ============================================================
// 服务端数据仓库（进程内单例，globalThis 保证 HMR 下存活）
// 生产替换路径：PostgreSQL 多 schema（见 AGENTS.md / PRD §7）。
// ============================================================
import { CASE_TEMPLATES, hasSimulationContent, resolvePublishedVersion, STATE_DEFS, studentCaseDisplay } from "../domain/case-data";
import { BASE_VITALS } from "../domain/engine";
import { getSimProfile } from "../domain/sim-profiles";
import { RUBRIC_VERSION } from "../domain/rubric-data";
import { ROSTER } from "./roster-data";
import type { CaseTemplate, CaseVersion, Session, User, VersionEvent } from "../domain/types";

export const USERS: (User & { password: string })[] = [
  // 两个学生测试账号（演示账号，按真实学号/姓名口径展示；内部以 id 关联会话/前置测试记录，username 仅登录凭证）
  { id: "u-student-01", username: "2023050108", password: "demo-student-only", name: "张明", role: "student", className: "2023 级临床医学 5 班" },
  { id: "u-student-02", username: "2023060215", password: "demo-student-only", name: "陈思雨", role: "student", className: "2023 级临床医学 6 班" },
  // 主管理账号（不对外展示，由管理员私下持有）：管理全部学生数据 + 管理其他教师账号
  { id: "u-teacher-01", username: "teacher01", password: process.env.TEACHER_ADMIN_PASSWORD || require("node:crypto").randomBytes(32).toString("hex"), name: "李教授", role: "teacher", isAdmin: true },
];

// ---------- 真实学生名册（教务名单导入）与教师端编辑覆盖层 ----------

/** 名册学生内部 id：u-roster-<学号>（稳定、与 username 解耦，便于改名/改班后会话仍关联） */
export function rosterUserId(username: string): string {
  return `u-roster-${username}`;
}
/** 初始密码 = 学号后 6 位 */
export function rosterInitialPassword(username: string): string {
  return username.slice(-6);
}

/** 教师端学生管理编辑项（内存覆盖层；演示环境口径，重启后恢复名册种子） */
export interface UserEdit {
  name?: string;
  major?: string;
  className?: string;
  password?: string;
  disabled?: boolean;
  editedBy?: string;
  editedAt?: string;
}

type FullUser = User & { password: string };

/** 管理员创建的教师账号（内存，与演示数据同口径：重启后清空，仅保留内置主管理账号） */
export interface CustomTeacher {
  id: string; // u-teacher-<username>
  username: string;
  name: string;
  password: string;
}

/** 合并后的全量账号：内置账号 + 管理员创建的教师 + 名册学生（统一应用编辑覆盖层）。停用后仍返回但 disabled=true，由登录层拦截。 */
export function getAllUsers(): FullUser[] {
  const store = getStore();
  const edits = store.userEdits;
  const withEdits = <T extends FullUser>(u: T): T => {
    const e = edits.get(u.id);
    if (!e) return u;
    return {
      ...u,
      name: e.name ?? u.name,
      password: e.password ?? u.password,
      disabled: e.disabled ?? u.disabled ?? false,
    };
  };
  const base: FullUser[] = USERS.map((u) => withEdits({ ...u }));
  const custom: FullUser[] = [...store.customTeachers.values()].map((t) =>
    withEdits({ ...t, role: "teacher" as const, disabled: false })
  );
  const rosterUsers: FullUser[] = ROSTER.map((r) => {
    const e = edits.get(rosterUserId(r.username));
    return {
      id: rosterUserId(r.username),
      username: r.username,
      password: e?.password ?? rosterInitialPassword(r.username),
      name: e?.name ?? r.name,
      role: "student" as const,
      major: e?.major ?? r.major,
      className: e?.className ?? r.className,
      disabled: e?.disabled ?? false,
    };
  });
  return [...base, ...custom, ...rosterUsers];
}

/** 仅名册学生（学生管理模块数据源；演示账号不在其列） */
export function getRosterUsers(): FullUser[] {
  return getAllUsers().filter((u) => u.id.startsWith("u-roster-"));
}

/** 全部教师账号（内置 + 管理员创建；教师管理模块数据源） */
export function getTeacherUsers(): FullUser[] {
  return getAllUsers().filter((u) => u.role === "teacher");
}

/** 教师端学生管理编辑落库（内存覆盖层，与既有演示数据同口径） */
export function applyUserEdit(id: string, patch: Omit<UserEdit, "editedBy" | "editedAt">, actor: string): UserEdit | null {
  if (!id.startsWith("u-roster-")) return null; // 仅名册学生可编辑（演示/教师账号不开放）
  if (!ROSTER.some((r) => rosterUserId(r.username) === id)) return null;
  const store = getStore();
  const prev = store.userEdits.get(id) ?? {};
  const next: UserEdit = { ...prev, ...patch, editedBy: actor, editedAt: new Date().toISOString() };
  store.userEdits.set(id, next);
  return next;
}

/** 管理员创建教师账号；username 全局唯一（含学生学号/演示账号），冲突返回 null */
export function createTeacher(input: { username: string; name: string; password: string }): CustomTeacher | null {
  const username = input.username.trim();
  if (getAllUsers().some((u) => u.username === username)) return null;
  const teacher: CustomTeacher = {
    id: `u-teacher-${username}`,
    username,
    name: input.name.trim(),
    password: input.password,
  };
  getStore().customTeachers.set(teacher.id, teacher);
  return teacher;
}

/** 管理员编辑教师账号（改名/重置密码/停用启用），写 userEdits 覆盖层；目标必须是已存在的教师账号 */
export function applyTeacherEdit(id: string, patch: Omit<UserEdit, "editedBy" | "editedAt">, actor: string): UserEdit | null {
  const target = getAllUsers().find((u) => u.id === id && u.role === "teacher");
  if (!target) return null;
  const store = getStore();
  const prev = store.userEdits.get(id) ?? {};
  const next: UserEdit = { ...prev, ...patch, editedBy: actor, editedAt: new Date().toISOString() };
  store.userEdits.set(id, next);
  return next;
}

export const PROMPT_VERSION_ID = "prompt-v1.0";
export const KNOWLEDGE_RELEASE_ID = "krel-2026-08-09";

export type KnowledgeReleaseStatus = "DRAFT" | "QUALITY_CHECK" | "REVIEWED" | "PUBLISHED";
export interface KnowledgeRelease {
  id: string;
  status: KnowledgeReleaseStatus;
  modifiedBy: string;
  updatedAt: string;
}

interface StoreShape {
  sessions: Map<string, Session>;
  caseTemplates: CaseTemplate[];
  pretestBest: Map<string, number>; // `${studentId}:${caseId}` -> 该病前置知识测试最好成绩（答对题数）
  pretestMeta: Map<string, { attempts: number; lastScore: number; lastAt: string }>; // `${studentId}:${caseId}` -> 作答元信息
  knowledgeRelease: KnowledgeRelease; // 当前生效知识包（会话锁定的 knowledgeReleaseId 来源）
  knowledgeReleaseHistory: KnowledgeRelease[];
  userEdits: Map<string, UserEdit>; // 账号 id -> 教师端编辑覆盖层（名册学生 + 教师账号）
  customTeachers: Map<string, CustomTeacher>; // 管理员创建的教师账号（id -> 账号）
  seedDone: boolean;
}

const g = globalThis as unknown as { __AOSC_STORE__?: StoreShape };

function createStore(): StoreShape {
  return {
    sessions: new Map(),
    caseTemplates: CASE_TEMPLATES,
    pretestBest: new Map(),
    pretestMeta: new Map(),
    knowledgeRelease: {
      id: KNOWLEDGE_RELEASE_ID, status: "PUBLISHED",
      modifiedBy: "李教授", updatedAt: "2026-08-09T23:30:00.000Z",
    },
    knowledgeReleaseHistory: [],
    userEdits: new Map(),
    customTeachers: new Map(),
    seedDone: false,
  };
}

export function getStore(): StoreShape {
  if (!g.__AOSC_STORE__) {
    g.__AOSC_STORE__ = createStore();
    seedDemoSessions(g.__AOSC_STORE__);
  }
  // HMR 兼容：老单例补齐新增字段
  if (!g.__AOSC_STORE__.pretestBest) {
    g.__AOSC_STORE__.pretestBest = new Map();
  }
  if (!g.__AOSC_STORE__.pretestMeta) {
    g.__AOSC_STORE__.pretestMeta = new Map();
  }
  if (!g.__AOSC_STORE__.knowledgeRelease) {
    g.__AOSC_STORE__.knowledgeRelease = {
      id: KNOWLEDGE_RELEASE_ID, status: "PUBLISHED",
      modifiedBy: "李教授", updatedAt: "2026-08-09T23:30:00.000Z",
    };
  }
  if (!g.__AOSC_STORE__.knowledgeReleaseHistory) {
    g.__AOSC_STORE__.knowledgeReleaseHistory = [];
  }
  if (!g.__AOSC_STORE__.userEdits) {
    g.__AOSC_STORE__.userEdits = new Map();
  }
  if (!g.__AOSC_STORE__.customTeachers) {
    g.__AOSC_STORE__.customTeachers = new Map();
  }
  syncCaseTemplates(g.__AOSC_STORE__);
  return g.__AOSC_STORE__;
}

// 种子数据升级兼容：合入新增病例/版本，保留运行时状态（已发布/冲突确认不覆盖）
function syncCaseTemplates(store: StoreShape): void {
  for (const seed of CASE_TEMPLATES) {
    const existing = store.caseTemplates.find((c) => c.id === seed.id);
    if (!existing) {
      store.caseTemplates.push(seed);
      continue;
    }
    for (const sv of seed.versions) {
      if (!existing.versions.some((v) => v.id === sv.id)) {
        existing.versions.push(sv);
      }
    }
  }
}

export function getSession(id: string): Session | undefined {
  const s = getStore().sessions.get(id);
  // 兼容早期创建的会话：补齐五环节字段
  if (s) {
    if (!s.stage) s.stage = "inquiry";
    if (!s.reports) s.reports = [];
  }
  return s;
}

/** 版本操作留痕（发布/撤回/归档/恢复/复制/编辑/冲突确认统一入口） */
export function pushVersionEvent(v: CaseVersion, action: VersionEvent["action"], actor: string, detail?: string): void {
  if (!v.history) v.history = [];
  v.history.push({ action, actor, at: new Date().toISOString(), detail });
}

/**
 * 创建诊疗会话：按 caseId 动态解析当前已发布版本并锁定四版本。
 * 默认病例 case-aosc；病例无已发布版本或未绑定模拟引擎时抛错（由路由层转 409）。
 */
export function createSession(studentId: string, caseId = "case-aosc"): Session {
  const store = getStore();
  const tpl = store.caseTemplates.find((c) => c.id === caseId);
  if (!tpl) throw new Error("病例不存在");
  const published = resolvePublishedVersion(tpl);
  if (!published) throw new Error(`「${tpl.title}」暂无已发布版本，请联系教师发布后再进入模拟`);
  if (!hasSimulationContent(tpl.id)) {
    throw new Error(`「${tpl.title}」暂未开放模拟诊疗（当前支持病例资料学习）`);
  }
  const id = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const s: Session = {
    id,
    studentId,
    caseId,
    caseVersionId: published.id,
    rubricVersionId: RUBRIC_VERSION.id,
    knowledgeReleaseId: store.knowledgeRelease.id,
    promptVersionId: PROMPT_VERSION_ID,
    status: "active",
    currentState: "S0",
    stateVersion: 1,
    simMinute: 0,
    condition: "baseline",
    vitals: { ...(getSimProfile(caseId)?.baseVitals ?? BASE_VITALS) },
    stage: "inquiry",
    reports: [],
    askedTopics: [],
    quickTopics: [],
    topicAskCounts: {},
    examPrepSteps: [],
    examPrepDone: false,
    examPrepReminded: false,
    examClosingDone: false,
    performedExams: [],
    orders: [],
    diagnoses: [],
    treatments: [],
    communications: [],
    note: null,
    dialogue: [],
    tutor: [],
    safety: [],
    lastKeyActionAt: 0,
    createdAt: new Date().toISOString(),
    events: [],
  };
  s.events.push({
    id: `ev_start_${id}`,
    seq: 1,
    type: "SESSION_STARTED",
    simMinute: 0,
    payload: {
      caseVersionId: s.caseVersionId,
      rubricVersionId: s.rubricVersionId,
      knowledgeReleaseId: s.knowledgeReleaseId,
      promptVersionId: s.promptVersionId,
      caseId: tpl.id,
      caseTitle: tpl.title,
      caseVersion: published.version,
      patient: `${tpl.identity.name}，${tpl.identity.sex}，${tpl.identity.age} 岁`,
      chiefComplaint: tpl.identity.chiefComplaint,
      stage: STATE_DEFS[0].title,
    },
    serverAt: new Date().toISOString(),
  });
  store.sessions.set(id, s);
  return s;
}

// ---------- 教师端演示数据：确定性生成的历史会话 ----------
export interface HistoricalSession {
  id: string;
  studentName: string;
  className: string;
  /** 推演的病例 id（多病例分布，体现全疾病可推演） */
  caseId: string;
  caseTitle: string;
  moduleScore: number;
  competencyScore: number;
  finalScore: number;
  simMinutes: number;
  /** 真实练习用时（分钟）：进入会话开始问诊 → 提交治疗方案结束练习；演示种子按虚拟时钟比例确定性映射 */
  realMinutes: number;
  safetyEvents: string[];
  tutorL: [number, number, number];
  competency: { flow: number; know: number; decide: number; think: number; comm: number };
  completedAt: string;
}

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 40 名演示学生（跨 4 个平行班，5/6/7/8 班各 10 人），用于教师端历史会话种子
const DEMO_STUDENTS: { name: string; className: string }[] = [
  { name: "王晓萌", className: "2023 级临床医学 5 班" },
  { name: "李思远", className: "2023 级临床医学 5 班" },
  { name: "陈佳怡", className: "2023 级临床医学 5 班" },
  { name: "刘子涵", className: "2023 级临床医学 5 班" },
  { name: "罗子墨", className: "2023 级临床医学 5 班" },
  { name: "唐诗雨", className: "2023 级临床医学 5 班" },
  { name: "林浩然", className: "2023 级临床医学 5 班" },
  { name: "苏婉清", className: "2023 级临床医学 5 班" },
  { name: "曹俊杰", className: "2023 级临床医学 5 班" },
  { name: "蔡明轩", className: "2023 级临床医学 5 班" },
  { name: "赵一凡", className: "2023 级临床医学 6 班" },
  { name: "孙雨桐", className: "2023 级临床医学 6 班" },
  { name: "周天佑", className: "2023 级临床医学 6 班" },
  { name: "吴雅静", className: "2023 级临床医学 6 班" },
  { name: "郑浩然", className: "2023 级临床医学 6 班" },
  { name: "林梦琪", className: "2023 级临床医学 6 班" },
  { name: "梁诗涵", className: "2023 级临床医学 6 班" },
  { name: "韩明轩", className: "2023 级临床医学 6 班" },
  { name: "谢雨欣", className: "2023 级临床医学 6 班" },
  { name: "邓子轩", className: "2023 级临床医学 6 班" },
  { name: "黄志远", className: "2023 级临床医学 7 班" },
  { name: "徐若曦", className: "2023 级临床医学 7 班" },
  { name: "何俊熙", className: "2023 级临床医学 7 班" },
  { name: "高欣然", className: "2023 级临床医学 7 班" },
  { name: "宋奕辰", className: "2023 级临床医学 7 班" },
  { name: "冯静怡", className: "2023 级临床医学 7 班" },
  { name: "沈梦瑶", className: "2023 级临床医学 7 班" },
  { name: "许文静", className: "2023 级临床医学 7 班" },
  { name: "袁浩然", className: "2023 级临床医学 7 班" },
  { name: "潘晓燕", className: "2023 级临床医学 7 班" },
  { name: "董天佑", className: "2023 级临床医学 8 班" },
  { name: "蒋梦琪", className: "2023 级临床医学 8 班" },
  { name: "贾思远", className: "2023 级临床医学 8 班" },
  { name: "魏佳怡", className: "2023 级临床医学 8 班" },
  { name: "丁一凡", className: "2023 级临床医学 8 班" },
  { name: "薛雅静", className: "2023 级临床医学 8 班" },
  { name: "阎浩然", className: "2023 级临床医学 8 班" },
  { name: "段雨泽", className: "2023 级临床医学 8 班" },
  { name: "雷静怡", className: "2023 级临床医学 8 班" },
  { name: "钱子睿", className: "2023 级临床医学 8 班" },
];

// 40 条安全事件分布（约 1/3 触发封顶；文案通用化，适配多病例）
const SAFETY_POOL: string[][] = [
  [],
  [],
  ["危重症识别失败"],
  [],
  [],
  ["感染源控制错误（病因处理延误）"],
  [],
  [],
  ["复苏与优先级错误（休克后复苏延误）"],
  [],
  [],
  ["禁忌治疗/用药错误"],
  [],
  ["危重症识别失败"],
  [],
  [],
  [],
  ["虚假/矛盾记录"],
  [],
  [],
  [],
  ["复苏与优先级错误（休克后复苏延误）"],
  [],
  [],
  ["感染源控制错误（病因处理延误）"],
  [],
  [],
  ["危重症识别失败"],
  [],
  [],
  ["禁忌治疗/用药错误"],
  [],
  [],
  ["复苏与优先级错误（休克后复苏延误）"],
  [],
  [],
  ["感染源控制错误（病因处理延误）"],
  [],
  ["危重症识别失败"],
  [],
];

// 演示病例分布：10 个可推演病例，AOSC（深度引擎核心）约 40%，其余九大分类代表病例确定性轮转
const DEMO_CASE_AOSC = "case-aosc";
const DEMO_EXTRA_CASES = [
  "case-appendicitis", "case-peptic-ulcer", "case-ugib", "case-acute-pancreatitis",
  "case-sbo", "case-colorectal-ca", "case-cirrhosis", "case-esophageal-ca", "case-intestinal-tb",
];
// 学生 i 的演示病例（纯函数，与随机种子无关）：i%5∈{0,3} 为 AOSC（16 人），其余 24 人轮转九大分类病例
function demoCaseFor(i: number): string {
  if (i % 5 === 0 || i % 5 === 3) return DEMO_CASE_AOSC;
  const extraSeq = Math.floor(i / 5) * 3 + [1, 2, 4].indexOf(i % 5);
  return DEMO_EXTRA_CASES[extraSeq % DEMO_EXTRA_CASES.length];
}

function seedDemoSessions(store: StoreShape): void {
  if (store.seedDone) return;
  store.seedDone = true;
  const rand = mulberry32(20260809);
  const base = Date.parse("2026-08-09T08:00:00.000Z");
  // 能力分层：优秀/中等/偏弱 三档，使分数分布更真实
  const tier = (i: number) => (i % 5 === 0 ? 0 : i % 5 <= 2 ? 1 : 2); // 0=偏弱 1=中等 2=优秀
  const baseOf = (t: number) => (t === 2 ? 78 : t === 1 ? 66 : 50);
  const spanOf = (t: number) => (t === 2 ? 18 : t === 1 ? 22 : 26);
  const hist: HistoricalSession[] = DEMO_STUDENTS.map((stu, i) => {
    const t = tier(i);
    const b = baseOf(t), sp = spanOf(t);
    // 五维岗位胜任力 v2.0：各维归一化 0-100（流程/知识/决策/思维/沟通）
    const flow = Math.min(100, b + Math.round(rand() * sp));
    const know = Math.min(100, b - 3 + Math.round(rand() * sp));
    const decide = Math.min(100, b - 6 + Math.round(rand() * sp));
    const think = Math.min(100, b - 4 + Math.round(rand() * sp));
    const comm = Math.min(100, b + 2 + Math.round(rand() * sp));
    const comp = Math.round(((flow + know + decide + think + comm) / 5) * 10) / 10;
    const safety = SAFETY_POOL[i];
    const capped = safety.length ? Math.min(comp, 70) : comp;
    const caseId = demoCaseFor(i);
    const sim = 65 + Math.round(rand() * 160);
    // 真实用时与虚拟时钟逻辑对接：虚拟时钟远快于真实时间（问诊/检查按虚拟分钟计费），真实练习用时约为虚拟的 0.14~0.22 倍
    const realMinutes = Math.max(12, Math.round(sim * (0.14 + rand() * 0.08)));
    return {
      id: `hist_${i + 1}`,
      studentName: stu.name,
      className: stu.className,
      caseId,
      caseTitle: studentCaseDisplay(caseId)?.title ?? caseId,
      moduleScore: comp,
      competencyScore: comp,
      finalScore: capped,
      simMinutes: sim,
      realMinutes,
      safetyEvents: safety,
      tutorL: [Math.round(rand() * 4), Math.round(rand() * 3), Math.round(rand() * 2)] as [number, number, number],
      competency: { flow, know, decide, think, comm },
      completedAt: new Date(base + i * 3600_000).toISOString(),
    };
  });
  (store as StoreShape & { history?: HistoricalSession[] }).history = hist;
}

export function getHistory(): HistoricalSession[] {
  const store = getStore() as StoreShape & { history?: HistoricalSession[] };
  // 种子升级：历史会话条数与当前演示学生数不一致（旧种子/旧单例）时，重新播种为最新口径
  if ((store.history ?? []).length !== DEMO_STUDENTS.length) {
    store.seedDone = false;
    seedDemoSessions(store);
  }
  const hist = store.history ?? [];
  // 种子升级兼容：旧演示数据无真实用时字段，按虚拟时钟 0.18 倍纯函数补齐（确定性，无需重播种子）
  for (const h of hist) {
    if (typeof h.realMinutes !== "number") h.realMinutes = Math.max(12, Math.round(h.simMinutes * 0.18));
  }
  // 种子升级兼容：旧演示数据非 0-100 五维口径（v1.2 权重 15/20/25/30/10 或更早的 /20 均分），统一迁移为 v2.0 五维 0-100
  for (const h of hist) {
    const legacy = h.competency as { flow: number; know: number; comm: number; think: number; note?: number; decide?: number };
    const alreadyV2 = legacy.decide !== undefined && legacy.flow <= 100 && legacy.know <= 100
      && legacy.think <= 100 && legacy.comm <= 100 && legacy.note === undefined;
    if (alreadyV2) continue;
    const v2 = {
      flow: Math.round((legacy.flow / 15) * 100),
      know: Math.round((legacy.know / 20) * 100),
      decide: legacy.note !== undefined ? Math.round((legacy.note / 10) * 100) : Math.round(((legacy.decide ?? 14) / 20) * 100),
      think: Math.round((legacy.think / 30) * 100),
      comm: Math.round((legacy.comm / 25) * 100),
    };
    h.competency = v2;
    h.competencyScore = Math.round(((v2.flow + v2.know + v2.decide + v2.think + v2.comm) / 5) * 10) / 10;
  }
  return hist;
}

/** 实时会话真实练习用时（分钟）：会话创建（进入开始问诊）→ 完成评分（提交治疗方案结束）；未完成返回 null */
export function realMinutesOfSession(s: Session): number | null {
  if (!s.completedAt) return null;
  const ms = Date.parse(s.completedAt) - Date.parse(s.createdAt);
  return Number.isFinite(ms) && ms >= 0 ? Math.max(1, Math.round(ms / 60000)) : null;
}
