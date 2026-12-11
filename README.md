# ARC Ops

Next.js 15 + Supabase port of the single-file `reference/arc-ops-prototype.html`.

The prototype's JS is preserved verbatim inside `lib/prototype.ts` — only the four
`localStorage` touch points are swapped for Supabase calls in `lib/db.ts`. The body
HTML is lifted as a string and rendered with `dangerouslySetInnerHTML`, so the
prototype's `document.querySelector`/`innerHTML` patterns keep working.

## Local dev

```
npm install
npm run build      # type-checks + production build
npx vitest run     # all tests pass
```

## Deploy steps (human-supervised — agent will NOT run these)

1. **Create a Supabase project.** Note its URL, anon key, and service role key.
2. **Apply the schema.** This is a one-time bootstrap for a brand-new, empty
   project — run the contents of `supabase/schema.sql` against it directly
   (e.g. with `psql`). This creates all six tables, the `data_updated_at`
   trigger, and opens RLS to anonymous read/write. Every schema change after
   this point ships through GitHub — see "Database changes" below.
3. **Set env vars in your deploy target (e.g. Vercel):**
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (only needed locally for the seed script — do
     not expose this in any browser-facing context)
4. **Seed the database.** With those env vars in `.env.local`, run:
   ```
   npx tsx scripts/seed.ts
   ```
   This truncates all six tables and loads `reference/seed-data.json`. Prints
   row counts on success.
5. **Deploy.** `vercel deploy` (or your platform of choice).

## Database changes

No manual edits in Supabase — SQL editor included. Every schema change ships
as a new `supabase/NN_name.sql` file (numbered, after `08`), merged to main.
`.github/workflows/db-migrate.yml` runs `scripts/db-migrate.sh` on every push
to main that touches `supabase/**` (and on demand via `workflow_dispatch`),
applying any migration not yet recorded in `public.schema_migrations`.

## Auth model

There is none. Anyone with the URL can read and write — same as the prototype.
RLS policies are `using (true) with check (true)` on every table. The
admin/viewer toggle in the top right is honor-system, client-side only.
