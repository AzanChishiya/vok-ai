# Supabase setup

## Status
- The web app supports Supabase Auth and conversation/message sync **when env vars are present**.
- The connected Supabase account currently has two projects: one active (`cardmaxxin`, another app) and one inactive. The free plan allows two active projects, so a new VOK.AI project could not be created without pausing/upgrading. VOK.AI did not touch the other project's data.
- Without env vars, the app runs in **local device mode** and labels it clearly.

## Create / activate the project
1. Free a project slot (pause an unused project in the Supabase dashboard) or use the inactive project after restoring it. Do not upgrade plan without approval.
2. Create a project (region close to users).
3. Open **SQL Editor** and run `supabase/migrations/0001_vok.sql`.
   - It drops the old prototype tables (`vok_profiles`, `vok_conversations`, `vok_training_corpus`) and creates the full schema with RLS.
4. In **Authentication → Providers → Email**: enable Email, and disable **Confirm email** — usernames map to synthetic addresses `username@vok.ai`, which cannot receive mail. (Email password recovery therefore needs a real email field or an admin flow; not implemented in this build.)
5. Copy **Project URL** and **anon public key** into Vercel env vars:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
6. Redeploy.

Never expose the `service_role` key in the browser or in `NEXT_PUBLIC_*` variables.

## Schema summary (`public.vok_*`)
| Table | Purpose | Owner key |
|---|---|---|
| `vok_profiles` | username (unique, validated format) | `id = auth.uid()` |
| `vok_conversations` | conversation metadata | `user_id` |
| `vok_messages` | messages with role check and size limit | `user_id` + conversation owner check |
| `vok_projects` | project metadata, https repo URL check | `user_id` |
| `vok_memories` | typed memory, importance 1–5, pinned | `user_id` |
| `vok_agent_runs` | task metadata, steps JSON, status | `user_id` |
| `vok_knowledge_docs` | URL, title, content, licence, approval, injection flags | `user_id` |
| `vok_usage_daily` | requests, tokens, training steps per day | `(user_id, day)` |
| `vok_user_settings` | settings JSON | `user_id` |
| `vok_audit_logs` | security/audit metadata | `user_id` |
| `vok_attachments` | R2 key + file metadata | `user_id` |

## RLS
- RLS is enabled on every table.
- Policies restrict `select`, `insert`, `update`, `delete` to `user_id = auth.uid()` (profiles: `id = auth.uid()`).
- `anon` has all table privileges revoked.
- Foreign keys cascade from `auth.users`, so deleting the auth user removes all owned rows (account deletion).
- Indexes exist on user + time for conversations, messages, projects, memories, runs, knowledge, audit, attachments.

## What the client syncs now
- Signup/login/logout via `supabase.auth`.
- Profile upsert (`vok_profiles`).
- Conversations and messages: created on first message, appended per exchange, loaded on login, delete from sidebar (`src/lib/cloud.ts`).
- Other workspaces persist in localStorage on this device. Their Supabase tables exist for the next sync step.
- Export and delete-all are implemented in Settings; "delete all data" deletes the user's Supabase rows as well when signed in with Supabase.

## Free-tier limits (checked December 2026)
2 active projects · 500 MB database · 1 GB storage · 5 GB egress (+5 GB cached) · 50k MAU · 500k Edge Function invocations · pauses after 1 week of inactivity · no backups on Free. Source: supabase.com/pricing.

## Notes
- Email rate limit on the built-in sender is 2/hour. With confirmation disabled this rarely matters.
- Free projects have no backups. Add a manual `pg_dump` schedule or upgrade before real user data matters.
- Password recovery for synthetic `@vok.ai` addresses is not functional. Add an email field to profiles and use `supabase.auth.resetPasswordForEmail` when that becomes a requirement.
