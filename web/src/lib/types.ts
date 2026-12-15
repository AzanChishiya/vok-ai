export type Role = "user" | "assistant";

export type Msg = {
  id: string;
  role: Role;
  text: string;
  createdAt: number;
  engine?: string;
  trainingLoss?: number;
};

export type Conversation = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Msg[];
};

export type Project = {
  id: string;
  name: string;
  description: string;
  repo?: string;
  createdAt: number;
};

export type MemoryKind = "preference" | "project" | "fact" | "task" | "document" | "conversation";

export type MemoryItem = {
  id: string;
  kind: MemoryKind;
  text: string;
  tags: string[];
  importance: number;
  source?: string;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
};

export type LicenseKind = "permissive" | "copyleft" | "unknown" | "restricted";

export type KnowledgeDoc = {
  id: string;
  url: string;
  title: string;
  content: string;
  license: LicenseKind;
  fetchedAt: number;
  approved: boolean;
  flags: string[];
};

export type StepStatus = "pending" | "running" | "done" | "failed" | "rejected" | "skipped";

export type AgentStep = {
  title: string;
  tool?: string | null;
  status: StepStatus;
  note?: string;
  requiresApproval?: boolean;
};

export type AgentRun = {
  id: string;
  task: string;
  specialist: string;
  status: "done" | "failed" | "cancelled" | "awaiting_approval";
  steps: AgentStep[];
  createdAt: number;
  summary: string;
};

export type Settings = {
  theme: "light" | "dark" | "system";
  defaultModel: string;
  streaming: boolean;
  training: boolean;
  autoMemory: boolean;
  systemPrompt: string;
  useRemote: boolean;
};

export type Usage = {
  requests: number;
  tokens: number;
  trainSteps: number;
  days: Record<string, { requests: number; tokens: number }>;
};

export type AuditEvent = {
  id: string;
  at: number;
  action: string;
  detail: string;
};

export type AppData = {
  conversations: Conversation[];
  projects: Project[];
  memories: MemoryItem[];
  knowledge: KnowledgeDoc[];
  runs: AgentRun[];
  settings: Settings;
  usage: Usage;
  audit: AuditEvent[];
  activeConversationId?: string;
  activeProjectId?: string;
};

export type Session = {
  id: string;
  username: string;
  mode: "supabase" | "local";
  expiresAt: number;
};

export type EngineHealth = {
  configured: boolean;
  status: string;
  backend?: string;
  model?: string;
  healthy?: boolean;
  error?: string;
};
