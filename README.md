# ARC Ops Calendar — Phase 1 (calendar slice)

This is the first deployable slice: the **calendar + admin login**, wired to Supabase.
Once this works live, the posted tracker, inbound hours, drag, and daily email get
added the same way.

## What's included
- `app/` — the Next.js app (calendar page, layout)
- `lib/` — Supabase client, events data layer, auth helpers
- `supabase/01_schema.sql`, `02_rls.sql` — already run in your project
- `db/seed.js` — loads your exported backup into the DB
- `.env.example` — the environment variables you need

---

## Step 1 — Create the admin user in Supabase
1. Supabase dashboard → **Authentication** → **Users** → **Add user** → **Create new user**.
2. Enter the admin email + a password. Check **Auto Confirm User** so it's active immediately.
3. Remember this email/password — it's your edit login.

## Step 2 — Get this code into a Git repo
1. Put this whole folder in a new GitHub repo (or GitLab/Bitbucket).
2. Make sure `.env.example` is committed but you do **not** commit a real `.env`.

## Step 3 — Deploy to Vercel
1. Create a Vercel account, **Add New → Project**, import your repo.
2. Framework preset: **Next.js** (auto-detected).
3. Before deploying, add **Environment Variables** (Settings → Environment Variables).
   Copy the names from `.env.example` and fill in your real values:
   - `NEXT_PUBLIC_SUPABASE_URL` — your Supabase Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — your anon/public key
   - `NEXT_PUBLIC_ADMIN_EMAIL` — the admin email from Step 1
   - (the service-role, Resend, and cron vars come in a later phase — skip for now)
4. Deploy. Vercel gives you a URL like `https://arc-ops.vercel.app`.

## Step 4 — Test the slice
- Open the URL. You should see the calendar in **Viewer (read-only)** mode — no add/edit.
- Click **Admin login**, sign in with the Step 1 credentials. You should flip to
  **Admin (edit)** — now you can click days to add events, click events to edit/delete.
- Add an event, refresh the page → it should persist (it's in Supabase now).
- Open the URL in a private/incognito window (logged out) → you should see the event
  as a viewer, read-only, and clicking it shows the read-only detail card.

## Step 5 — (optional) Seed your real data now
If you want your exported data in:
```
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node db/seed.js path/to/arc-ops-backup.json
```
(Run locally; the service-role key must never be in the browser/repo.)
You can also wait and seed after all phases are in.

---

## If something breaks
- **Calendar loads but stuck on "Loading…" / load error** → check the two
  `NEXT_PUBLIC_SUPABASE_*` vars are correct in Vercel, then redeploy.
- **Login fails** → confirm the user exists in Supabase Auth and was "auto-confirmed."
- **Can edit as viewer / can't edit as admin** → RLS issue; tell me and I'll check the policies.

Tell me the result of Step 4 and I'll build the next phase (posted tracker + hours + email).
