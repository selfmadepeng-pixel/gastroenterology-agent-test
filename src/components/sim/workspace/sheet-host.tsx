"use client";

// SessionSheetHost · 工作台操作面板托管（检查/诊断/治疗/告知/环节报告）
// 打开状态由工作台页面外部控制（情境化入口），面板内部逻辑与接口保持原样。
// 注：查体已融入诊疗对话流（ChatPanel 查体模式），不再以 Sheet 形式承载。
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileSearch, Loader2, TriangleAlert } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Snapshot } from "@/lib/client/types";
import { authHeaders } from "@/lib/client/api";
import type { SheetCtx, SheetModule } from "../sheets/shared";
import { OrderSheet } from "../sheets/order-sheet";
import { DiagnosisSheet } from "../sheets/diagnosis-sheet";
import { TreatmentSheet } from "../sheets/treatment-sheet";
import { CommSheet } from "../sheets/comm-sheet";
import { ReportSheet } from "../sheets/report-sheet";

export type { SheetModule } from "../sheets/shared";

const TITLES: Record<Exclude<SheetModule, null>, string> = {
  order: "辅助检查 · 开立与判读",
  diagnosis: "诊断确立",
  treatment: "治疗决策",
  comm: "医患沟通与知情同意",
  report: "环节报告",
};

export function SessionSheetHost({
  ctx, snapshot, open, onOpenChange,
}: {
  ctx: SheetCtx;
  snapshot: Snapshot;
  open: SheetModule;
  onOpenChange: (mod: SheetModule) => void;
}) {
  return (
    <Sheet open={open !== null} onOpenChange={(v) => !v && onOpenChange(null)}>
      <SheetContent side="right" className="w-full overflow-y-auto bg-clinical-bg sm:max-w-md">
        <SheetHeader className="border-b border-slate-200 bg-white">
          <SheetTitle className="flex items-center gap-2 text-navy">
            <FileSearch className="h-4.5 w-4.5 text-medteal" />
            {open ? TITLES[open] : ""}
          </SheetTitle>
        </SheetHeader>
        <div className="p-4">
          {open === "order" && <OrderSheet ctx={ctx} snapshot={snapshot} />}
          {open === "diagnosis" && <DiagnosisSheet ctx={ctx} snapshot={snapshot} />}
          {open === "treatment" && <TreatmentSheet ctx={ctx} snapshot={snapshot} />}
          {open === "comm" && <CommSheet ctx={ctx} snapshot={snapshot} />}
          {open === "report" && <ReportSheet ctx={ctx} snapshot={snapshot} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** 结束复盘确认（满足结束条件=主操作；未满足=次级危险操作 + 二次确认） */
export function FinishConfirmDialog({
  sessionId, snapshot, open, onOpenChange,
}: {
  sessionId: string;
  snapshot: Snapshot;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const router = useRouter();
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const stageDone = snapshot.stage === "done";

  async function finish() {
    setFinishing(true);
    setFinishError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "评分失败");
      router.push(`/student/session/${sessionId}/debrief`);
    } catch (e) {
      setFinishError(e instanceof Error ? e.message : "提交失败");
      setFinishing(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            {!stageDone && <TriangleAlert className="h-5 w-5 text-danger-med" />}
            {stageDone ? "进入复盘报告？" : "提前结束本次模拟？"}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm">
              {!stageDone && (
                <p className="rounded-md border border-danger-med/30 bg-red-50 px-3 py-2 text-danger-med">
                  诊疗环节尚未全部完成，提前结束将按当前进度评分，未完成环节计 0 分。
                </p>
              )}
              <p>结束后规则引擎立即评定五维岗位胜任力分数并检查安全红线。当前进度：</p>
              <ul className="space-y-1 font-mono text-xs text-slate-600">
                <li>问诊话题 {snapshot.askedTopics.length} 个 · 查体 {snapshot.exams.filter((e) => e.performed).length} 项</li>
                <li>检查 {snapshot.orders.length} 项（判读 {snapshot.orders.filter((o) => o.viewed).length}） · 诊断 {snapshot.diagnoses.length} 版</li>
                <li>治疗 {snapshot.treatments.length} 项 · 告知 {snapshot.communications.length} 场 · 环节报告 {snapshot.reports.length} 份</li>
              </ul>
              {finishError && <p className="text-danger-med">{finishError}</p>}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={finishing}>再检查一下</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => { e.preventDefault(); void finish(); }}
            disabled={finishing}
            className={stageDone ? "bg-navy text-white hover:bg-navy/90" : "bg-danger-med text-white hover:bg-danger-med/90"}
          >
            {finishing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            {stageDone ? "确认进入复盘" : "确认提前结束并评分"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
