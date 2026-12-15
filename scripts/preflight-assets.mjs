// ============================================================
// 发布前预检 · 静态资源探针生成器
// 输出 src/generated/preflight-assets.json：
//   1) publicAssets：关键 public/ 资产存在性（登录场景图等，缺失页面仍能渲染但视觉降级）
//   2) leakScan：学生可见前端文案的泄题静态扫描（快捷提问/宏观阶段/Sheet 面板/聊天面板等，
//      扫描禁词命中情况；答案词允许出现在 domain（教师端口径）与 server（不下发）层）
// 用法：node scripts/preflight-assets.mjs
// ============================================================
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "src/generated/preflight-assets.ts");

const PUBLIC_ASSETS = [
  "/login-clinical-scene.jpg",
];

const BANNED = ["急性梗阻性化脓性胆管炎", "梗阻性化脓性胆管炎", "Reynolds", "雷诺", "Charcot", "夏科"];

// 学生端可见文案所在的前端源码（client 共享层 + 学生端页面/组件）
const SCAN_FILES = [
  "src/lib/client/quick-questions.ts",
  "src/lib/client/macro-stages.ts",
  "src/components/sim/chat-panel.tsx",
  "src/components/sim/workspace/task-column.tsx",
  "src/components/sim/sheets/report-sheet.tsx",
  "src/components/sim/sheets/diagnosis-sheet.tsx",
  "src/components/sim/sheets/note-sheet.tsx",
  "src/components/sim/sheets/order-sheet.tsx",
  "src/components/sim/sheets/treatment-sheet.tsx",
];

const report = {
  generatedAt: new Date().toISOString(),
  publicAssets: PUBLIC_ASSETS.map((p) => ({ path: p, exists: existsSync(join(ROOT, "public", p)) })),
  leakScan: SCAN_FILES.map((f) => {
    const abs = join(ROOT, f);
    if (!existsSync(abs)) return { file: f, banned: BANNED, hits: ["__FILE_MISSING__"] };
    const text = readFileSync(abs, "utf-8");
    return { file: f, banned: BANNED, hits: BANNED.filter((w) => text.includes(w)) };
  }),
};

mkdirSync(dirname(OUT), { recursive: true });
const ts = `// ============================================================
// 由 scripts/preflight-assets.mjs 自动生成，勿手改
// ============================================================
export interface PreflightAssetsReport {
  generatedAt: string;
  publicAssets: { path: string; exists: boolean }[];
  leakScan: { file: string; banned: string[]; hits: string[] }[];
}
const report: PreflightAssetsReport = ${JSON.stringify(report, null, 2)};
export default report;
`;
writeFileSync(OUT, ts, "utf-8");
const hits = report.leakScan.reduce((n, f) => n + f.hits.length, 0);
console.log(`[preflight-assets] assets=${report.publicAssets.filter((a) => a.exists).length}/${report.publicAssets.length} leakHits=${hits} -> src/generated/preflight-assets.ts`);
