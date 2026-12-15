"use client";

import { useState } from "react";
import { ClipboardPen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { Snapshot } from "@/lib/client/types";
import { FeedbackBox, postAction, type Feedback, type SheetCtx } from "./shared";

const FIELDS: { key: string; label: string; hint: string; rows: number }[] = [
  { key: "chiefComplaint", label: "主诉", hint: "概括主要症状与持续时间，如：腹痛 2 天，加重 6 小时", rows: 2 },
  { key: "presentHistory", label: "现病史", hint: "症状演变、伴随表现、诊治经过…", rows: 4 },
  { key: "physicalExam", label: "查体记录", hint: "只记录你实际执行过的查体项目及发现", rows: 3 },
  { key: "investigations", label: "辅助检查", hint: "只记录已回报并判读的检查结果", rows: 3 },
  { key: "diagnosis", label: "诊断", hint: "主诊断 + 严重度 + 病因", rows: 2 },
  { key: "treatment", label: "诊疗经过", hint: "已实施的治疗及时序", rows: 3 },
  { key: "communication", label: "沟通记录", hint: "告知对象、内容与知情同意情况", rows: 2 },
];

export function NoteSheet({ ctx, snapshot }: { ctx: SheetCtx; snapshot: Snapshot }) {
  const note = snapshot.note;
  const [form, setForm] = useState<Record<string, string>>(() => ({
    chiefComplaint: note?.chiefComplaint ?? "",
    presentHistory: note?.presentHistory ?? "",
    physicalExam: note?.physicalExam ?? "",
    investigations: note?.investigations ?? "",
    diagnosis: note?.diagnosis ?? "",
    treatment: note?.treatment ?? "",
    communication: note?.communication ?? "",
  }));
  const [busy, setBusy] = useState(false);
  const [fb, setFb] = useState<Feedback | null>(null);

  async function save() {
    setBusy(true);
    setFb(null);
    try {
      const res = await postAction<{ inconsistencies?: string[]; snapshot?: Snapshot }>(
        ctx.sessionId, "notes", form,
      );
      ctx.applySnapshot(res);
      if (res.inconsistencies && res.inconsistencies.length > 0) {
        setFb({
          type: "danger",
          text: `病历已保存，但发现事实不一致（虚假记录风险，评分将受影响）：\n${res.inconsistencies.map((i) => `· ${i}`).join("\n")}`,
        });
      } else {
        setFb({ type: "ok", text: "病历已保存，内容与事件流一致。" });
      }
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "保存失败" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <FeedbackBox fb={fb} />
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-navy">
          <ClipboardPen className="h-4 w-4 text-medteal" /> 首次病程记录
          {note && <span className="ml-auto text-xs font-normal text-slate-400">已保存 · 可修改重写</span>}
        </p>
        <div className="mt-3 space-y-3">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <Label className="text-xs">{f.label}</Label>
              <textarea
                value={form[f.key]}
                onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
                rows={f.rows}
                placeholder={f.hint}
                className="mt-1 w-full resize-none rounded-md border border-slate-200 px-3 py-2 text-sm leading-6 outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20"
              />
            </div>
          ))}
          <Button onClick={() => void save()} disabled={ctx.disabled || busy}
            className="w-full bg-navy text-white hover:bg-navy/90">
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            保存病历
          </Button>
        </div>
      </div>
      <p className="text-[11px] leading-4 text-slate-400">
        系统会比对病历与事件流：记录未实施的查体或未回报的检查将被判定为虚假记录。
      </p>
    </div>
  );
}
