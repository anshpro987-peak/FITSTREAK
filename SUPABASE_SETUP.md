# FITSTREAK Supabase Setup

This repository contains a Supabase migration and server adapter. The migration has not been applied because no Supabase project credentials or project URL were supplied.

## Required environment

```text
SUPABASE_URL
SUPABASE_ANON_KEY
```

Do not supply or commit a Supabase service-role key. The server uses the anonymous publishable key plus the user's access token. Row Level Security is the authorization boundary.

## Apply migration

Use the Supabase SQL editor or Supabase CLI:

```powershell
supabase db push
```

Apply both migrations in timestamp order:

```text
supabase/migrations/20261219000000_fitstreak_backend.sql
supabase/migrations/20261221000000_least_privilege_grants.sql
```

The migration creates:

- profiles
- activities
- goals
- preferences
- conversations
- conversation_members
- messages
- indexes
- RLS policies
- security-definer RPCs for conversation creation and membership management
- security-invoker RPCs for conversation/message pagination
- least-privilege table and RPC grants

## Auth provider

Configure Supabase Auth email:

- Enable email/password signup if password signin is used.
- Enable email OTP.
- Configure SMTP or Resend as the email provider.
- Configure a verified sending domain.
- Configure redirect URLs and site URL.

The server never fabricates OTP delivery. `delivery_not_verified` is returned for OTP and recovery requests.

## RLS verification required

Before production:

1. Create two independent test accounts.
2. Create private records for each account.
3. Verify account A cannot read account B's activities, goals, preferences or profile.
4. Verify account A cannot update or delete account B's records.
5. Verify account A cannot read or send to a conversation where they are not a member.
6. Verify only owner/admin can add or remove conversation members.
7. Verify duplicate `client_message_id` is rejected.

The migration is prepared, but actual RLS verification was not performed without live Supabase credentials.

## Cloudflare Turnstile

Optional server-side challenge verification:

```text
TURNSTILE_SECRET
TURNSTILE_VERIFY_URL
TURNSTILE_TIMEOUT_MS
TURNSTILE_REQUIRED
```

The server verifies the challenge at Cloudflare Siteverify. It does not trust a frontend success flag.

For production, set `TURNSTILE_REQUIRED=true` and provide `TURNSTILE_SECRET`.

## Vercel

`vercel.json` rewrites `/api/*` to `api/index.js`.

The Vercel function uses the server routes and Supabase REST/Auth APIs. It must not run a persistent local MiniMind process.

For MiniMind, use a separate persistent inference host and set:

```text
FITSTREAK_MINIMIND_URL
FITSTREAK_MINIMIND_TIMEOUT_MS
```
