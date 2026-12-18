# TASK: Line Hours names: never save line breaks

You're on the `fix/lh-name-newlines` branch. When you're done, commit, push, and open a PR with `gh pr create`. Do NOT merge it.

## Why
PR #31 turned the Line Hours row name into a textarea. Shift+Enter, or pasting multi-line text, can now put "\n" into a name. Main's sync.py matches OB workbooks by the row name, so a stray newline would quietly break that match.

## Do
- Normalise every name in `lib/prototype.ts`:
  - replace any \r or \n with a space
  - collapse runs of whitespace into one space
  - trim the ends
- Apply it in three places:
  - **On input and paste:** the textarea shows the cleaned value as you type.
  - **Before save,** for both the existing-row save (lhSaveItem) and the add-row (#lhAddName).
  - **On render,** so a name already stored with a newline displays on one line. Don't write anything on load.
- Shift+Enter must not insert a newline. It should commit, the same as Enter.
- The gap above the badges:
  - If `lhGrowName` makes the textarea 1–2px taller than its content (a phantom extra line), fix it with a `min-height` or a height calculation that doesn't round up.
  - Drop the `margin-top` on `.lhw-badges` if that's what causes the gap.
  - Purely cosmetic; keep it small.
- Don't change the save write path or payload, other than the name value being cleaned.

## Verify
- `pnpm test`, currently 278. Add tests:
  - paste "EA 940\nfoo" → saved name "EA 940 foo"
  - Shift+Enter adds no newline
  - a stored name containing "\n" renders on one line with 0 writes
- `pnpm build`.
- A Playwright check in Chrome (channel 'chrome') on local dev with stubbed data:
  - paste multi-line text, then check the payload name
  - screenshot the gap fix to `docs/screenshots/name-newlines/`
