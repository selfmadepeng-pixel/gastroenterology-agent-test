// ============================================================
// 由 scripts/preflight-assets.mjs 自动生成，勿手改
// ============================================================
export interface PreflightAssetsReport {
  generatedAt: string;
  publicAssets: { path: string; exists: boolean }[];
  leakScan: { file: string; banned: string[]; hits: string[] }[];
}
const report: PreflightAssetsReport = {
  "generatedAt": "2026-09-01T10:42:20.659Z",
  "publicAssets": [
    {
      "path": "/login-clinical-scene.jpg",
      "exists": true
    }
  ],
  "leakScan": [
    {
      "file": "src/lib/client/quick-questions.ts",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    },
    {
      "file": "src/lib/client/macro-stages.ts",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    },
    {
      "file": "src/components/sim/chat-panel.tsx",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    },
    {
      "file": "src/components/sim/workspace/task-column.tsx",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    },
    {
      "file": "src/components/sim/sheets/report-sheet.tsx",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    },
    {
      "file": "src/components/sim/sheets/diagnosis-sheet.tsx",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    },
    {
      "file": "src/components/sim/sheets/note-sheet.tsx",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    },
    {
      "file": "src/components/sim/sheets/order-sheet.tsx",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    },
    {
      "file": "src/components/sim/sheets/treatment-sheet.tsx",
      "banned": [
        "急性梗阻性化脓性胆管炎",
        "梗阻性化脓性胆管炎",
        "Reynolds",
        "雷诺",
        "Charcot",
        "夏科"
      ],
      "hits": []
    }
  ]
};
export default report;
