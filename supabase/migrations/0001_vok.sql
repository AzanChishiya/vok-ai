-- vok.ai schema (run in your Supabase project's SQL editor)
create table if not exists public.vok_profiles (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  created_at timestamptz default now()
);

create table if not exists public.vok_conversations (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  role_user text not null,
  role_assistant text not null,
  created_at timestamptz default now()
);

create table if not exists public.vok_training_corpus (
  id uuid primary key default gen_random_uuid(),
  source text,
  content text not null,
  created_at timestamptz default now()
);

alter table public.vok_profiles enable row level security;
alter table public.vok_conversations enable row level security;
alter table public.vok_training_corpus enable row level security;

create policy "vok_conv_select" on public.vok_conversations
  for select using (true);
create policy "vok_conv_insert" on public.vok_conversations
  for insert with check (true);

create policy "vok_corpus_select" on public.vok_training_corpus
  for select using (true);
create policy "vok_corpus_insert" on public.vok_training_corpus
  for insert with check (true);