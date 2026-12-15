"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Network, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PageError } from "@/components/page-error";
import { apiFetch } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import type { KnowledgeNode } from "@/lib/domain/types";
import { KnowledgeGraphView, kgFromDomain } from "@/components/knowledge/knowledge-graph-view";
import { KnowledgeAssistant, type AssistantTopic } from "@/components/knowledge/assistant-panel";

// 学生端 · 课程知识图谱 + 嵌入式 AI 助教（右栏常驻，点击知识点即讲解，可自由追问）
export default function StudentKnowledgePage() {
  const { me, authError } = useRequireRole("student");
  const [kg, setKg] = useState<KnowledgeNode[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [topic, setTopic] = useState<AssistantTopic | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const d = await apiFetch<{ nodes: KnowledgeNode[] }>("/api/student/knowledge");
      setKg(d.nodes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "知识图谱加载失败");
    }
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  const kgNodes = useMemo(() => (kg && kg.length > 0 ? kgFromDomain(kg) : []), [kg]);

  if (authError) return <PageError message={authError} onRetry={() => window.location.reload()} />;
  if (error) return <PageError message={error} onRetry={() => void load()} />;
  if (!me || !kg) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
      </div>
    );
  }

  return (
    <AppShell role="student" userName={me.name}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-bold leading-7 text-text-primary">
            <Network className="h-6 w-6 text-teal-600" /> 课程知识图谱
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            《消化病学》全课程知识总览 · 点击疾病章下钻，点击知识点由右侧 AI 助教讲解
          </p>
        </div>
        <p className="flex items-center gap-2 text-xs text-text-secondary">
          <ShieldAlert className="h-4 w-4" /> 仅展示已发布知识 · AI 讲解为教学辅助
        </p>
      </div>

      {/* 双栏：左图谱（自适应）+ 右 AI 助教（常驻 360px，随视口等高吸附） */}
      <div className="mt-5 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <KnowledgeGraphView
          nodes={kgNodes}
          courseName="消化病学"
          onAsk={(question, node) => setTopic({ question, title: node.path, nodeCode: node.id })}
        />
        <KnowledgeAssistant
          topic={topic}
          className="h-[560px] xl:sticky xl:top-6 xl:h-[calc(100vh-68px-3rem)]"
        />
      </div>
    </AppShell>
  );
}
