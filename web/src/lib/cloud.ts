"use client";

import { supabase } from "./supabase";
import type { Conversation, Msg } from "./types";

export function cloudEnabled(): boolean {
  return Boolean(supabase);
}

type Row = Record<string, unknown>;

export async function loadCloudConversations(userId: string): Promise<Conversation[]> {
  if (!supabase) return [];
  const { data: convs, error } = await supabase
    .from("vok_conversations")
    .select("id,title,created_at,updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error || !convs) return [];
  const ids = convs.map((c) => c.id as string);
  if (!ids.length) return [];
  const { data: msgs } = await supabase
    .from("vok_messages")
    .select("id,conversation_id,role,content,created_at")
    .in("conversation_id", ids)
    .order("created_at", { ascending: true })
    .limit(1000);
  return convs.map((c) => ({
    id: c.id as string,
    title: (c.title as string) || "Untitled",
    createdAt: new Date(c.created_at as string).getTime(),
    updatedAt: new Date(c.updated_at as string).getTime(),
    messages: (msgs || [])
      .filter((m) => m.conversation_id === c.id)
      .map((m) => ({
        id: m.id as string,
        role: m.role as Msg["role"],
        text: m.content as string,
        createdAt: new Date(m.created_at as string).getTime(),
      })),
  }));
}

export async function createCloudConversation(userId: string, id: string, title: string): Promise<void> {
  if (!supabase) return;
  await supabase.from("vok_conversations").insert({ id, user_id: userId, title });
}

export async function appendCloudMessage(userId: string, conversationId: string, msg: Msg): Promise<void> {
  if (!supabase) return;
  await supabase.from("vok_messages").insert({
    id: msg.id,
    conversation_id: conversationId,
    user_id: userId,
    role: msg.role,
    content: msg.text,
  });
  await supabase.from("vok_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId).eq("user_id", userId);
}

export async function deleteCloudConversation(userId: string, id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from("vok_conversations").delete().eq("id", id).eq("user_id", userId);
}

export async function deleteCloudData(userId: string): Promise<void> {
  if (!supabase) return;
  const tables = ["vok_messages", "vok_conversations", "vok_memories", "vok_projects", "vok_agent_runs", "vok_knowledge_docs", "vok_usage_daily", "vok_user_settings", "vok_audit_logs"];
  for (const t of tables) {
    await supabase.from(t).delete().eq("user_id", userId);
  }
  await supabase.from("vok_profiles").delete().eq("id", userId);
}

export async function saveCloudSettings(userId: string, settings: Row): Promise<void> {
  if (!supabase) return;
  await supabase.from("vok_user_settings").upsert({ user_id: userId, settings, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
}
