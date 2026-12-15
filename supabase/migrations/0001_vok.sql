-- VOK.AI platform schema — Supabase PostgreSQL (run in the SQL editor or with `supabase db push`).
-- PostgreSQL is the single source of truth for application data. No duplicate store in Cloudflare D1.
-- Every table has row level security. A user can only touch rows where user_id = auth.uid().

-- Clean up the early prototype tables if they exist (they had permissive policies).
drop table if exists public.vok_conversations cascade;
drop table if exists public.vok_training_corpus cascade;
drop table if exists public.vok_profiles cascade;

-- ---------- profiles ----------
create table public.vok_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z][a-z0-9_]{2,23}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- conversations ----------
create table public.vok_conversations (
  id text primary key check (char_length(id) between 8 and 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vok_conversations_user_updated_idx on public.vok_conversations (user_id, updated_at desc);

-- ---------- messages ----------
create table public.vok_messages (
  id text primary key check (char_length(id) between 8 and 64),
  conversation_id text not null references public.vok_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null check (char_length(content) between 1 and 100000),
  created_at timestamptz not null default now()
);
create index vok_messages_conversation_idx on public.vok_messages (conversation_id, created_at);
create index vok_messages_user_idx on public.vok_messages (user_id);

-- ---------- projects ----------
create table public.vok_projects (
  id text primary key check (char_length(id) between 8 and 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 4000),
  repo_url text check (repo_url is null or repo_url ~ '^https://'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vok_projects_user_idx on public.vok_projects (user_id, updated_at desc);

-- ---------- memory ----------
create table public.vok_memories (
  id text primary key check (char_length(id) between 8 and 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('preference', 'project', 'fact', 'task', 'document', 'conversation')),
  text text not null check (char_length(text) between 1 and 16384),
  tags text[] not null default '{}',
  importance smallint not null default 3 check (importance between 1 and 5),
  pinned boolean not null default false,
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vok_memories_user_idx on public.vok_memories (user_id, updated_at desc);

-- ---------- agent runs ----------
create table public.vok_agent_runs (
  id text primary key check (char_length(id) between 8 and 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  task text not null check (char_length(task) between 1 and 8000),
  specialist text not null,
  status text not null check (status in ('done', 'failed', 'cancelled', 'awaiting_approval')),
  steps jsonb not null default '[]'::jsonb,
  summary text not null default '',
  created_at timestamptz not null default now()
);
create index vok_agent_runs_user_idx on public.vok_agent_runs (user_id, created_at desc);

-- ---------- knowledge documents (provenance kept) ----------
create table public.vok_knowledge_docs (
  id text primary key check (char_length(id) between 8 and 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  url text not null check (url ~ '^https?://'),
  title text not null check (char_length(title) between 1 and 300),
  content text not null check (char_length(content) <= 200000),
  license text not null check (license in ('permissive', 'copyleft', 'unknown', 'restricted')),
  approved_for_training boolean not null default false,
  injection_flags text[] not null default '{}',
  fetched_at timestamptz not null default now()
);
create index vok_knowledge_user_idx on public.vok_knowledge_docs (user_id, fetched_at desc);

-- ---------- usage ----------
create table public.vok_usage_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  requests integer not null default 0 check (requests >= 0),
  tokens integer not null default 0 check (tokens >= 0),
  training_steps integer not null default 0 check (training_steps >= 0),
  primary key (user_id, day)
);

-- ---------- settings ----------
create table public.vok_user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------- audit metadata ----------
create table public.vok_audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (char_length(action) between 1 and 80),
  detail text not null default '' check (char_length(detail) <= 2000),
  created_at timestamptz not null default now()
);
create index vok_audit_user_idx on public.vok_audit_logs (user_id, created_at desc);

-- ---------- attachments metadata (bytes live in Cloudflare R2) ----------
create table public.vok_attachments (
  id text primary key check (char_length(id) between 8 and 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  r2_key text not null,
  filename text not null check (char_length(filename) between 1 and 200),
  content_type text not null check (char_length(content_type) between 1 and 120),
  size_bytes integer not null check (size_bytes between 0 and 10485760),
  conversation_id text references public.vok_conversations(id) on delete set null,
  created_at timestamptz not null default now()
);
create index vok_attachments_user_idx on public.vok_attachments (user_id, created_at desc);

-- ---------- row level security ----------
alter table public.vok_profiles enable row level security;
alter table public.vok_conversations enable row level security;
alter table public.vok_messages enable row level security;
alter table public.vok_projects enable row level security;
alter table public.vok_memories enable row level security;
alter table public.vok_agent_runs enable row level security;
alter table public.vok_knowledge_docs enable row level security;
alter table public.vok_usage_daily enable row level security;
alter table public.vok_user_settings enable row level security;
alter table public.vok_audit_logs enable row level security;
alter table public.vok_attachments enable row level security;

-- profiles: id is the auth user id
create policy vok_profiles_select on public.vok_profiles for select to authenticated using (id = auth.uid());
create policy vok_profiles_insert on public.vok_profiles for insert to authenticated with check (id = auth.uid());
create policy vok_profiles_update on public.vok_profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy vok_profiles_delete on public.vok_profiles for delete to authenticated using (id = auth.uid());

-- owner-only tables: select / insert / update / delete all require user_id = auth.uid()
do $$
declare t text;
begin
  foreach t in array array['vok_conversations','vok_messages','vok_projects','vok_memories','vok_agent_runs','vok_knowledge_docs','vok_usage_daily','vok_user_settings','vok_audit_logs','vok_attachments']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid())', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid())', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = auth.uid())', t || '_delete', t);
  end loop;
end $$;

-- Messages must belong to a conversation owned by the same user (defence in depth beyond user_id check).
create policy vok_messages_conversation_owner on public.vok_messages for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.vok_conversations c where c.id = conversation_id and c.user_id = auth.uid())
  );

-- anon role gets no table access at all
revoke all on all tables in schema public from anon;

-- Note: account deletion removes auth.users row; all rows cascade. Use the Supabase dashboard or an
-- Edge Function with the service role for auth-admin deletion. Never ship the service role to the browser.
