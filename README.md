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
2. **Apply the schema.** Open the Supabase SQL editor and paste the contents of
   `supabase/schema.sql`. Run it. This creates all six tables, the
   `data_updated_at` trigger, and opens RLS to anonymous read/write.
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

## Auth model

There is none. Anyone with the URL can read and write — same as the prototype.
RLS policies are `using (true) with check (true)` on every table. The
admin/viewer toggle in the top right is honor-system, client-side only.
