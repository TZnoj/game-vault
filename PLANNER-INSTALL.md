# Game Vault Planner — first functional build

Base: d722656eaa7c2877e16cf7b90e97200c21c78d67. Extract this patch into the repository root. Commit or back up your existing changes first. No credentials are included.

1. `npm ci`
2. Confirm DIRECT_URL points to the intended Supabase database and back it up.
3. `npx prisma migrate deploy` (adds four tables only).
4. `npx prisma generate`
5. `npm run build`
6. `npm run dev` and visit `/planner?year=2027`.
7. Verify the checklist below, then commit and push. Apply the migration before deploying the new application.

## Acceptance checklist
- [ ] Anonymous visitor can view planner but cannot mutate it.
- [ ] Admin can lock 2027 goal with zero games; edit 2027 list without altering goal.
- [ ] Explicit goal revision preserves prior revision.
- [ ] Add a game, change category/month/order/notes/hours, remove and re-add.
- [ ] Up Next persists across year changes.
- [ ] Considering games do not consume committed hours.
- [ ] Missing estimates are flagged; external ratings use existing fallback.
- [ ] Completing a game updates planner automatically; unplanned completions count toward annual goal.
- [ ] Current-year Goals uses locked target, otherwise existing 20-game default.
- [ ] Existing game details and enrichment still work.

## Analytics
Annual goal counts completed copies, consistent with existing Goals. Planned completion counts distinct game IDs with a completed copy dated in selected year. Known committed hours sum positive custom estimates or HLTB Main; missing estimates are excluded and flagged. Remaining planning budget = annual hours × (1 − reserve/100); feasibility compares known pending hours plus completed playthrough hours against that budget. Actual hours are whole playthrough hours attributed to completion year, not session logs. Genre/platform counts may overlap. Match snapshot uses the existing recommendation pool, which is a compatibility percentage, not a predicted review rating; games outside the pool have no snapshot.

## Scope gaps
Numeric ordering rather than drag-and-drop; no calibrated predicted rating, historical pace model, automatic sequel detection, full plan event history, carry-forward action or plan-gap-specific recommendation algorithm. No direct status mutation from Planner. Removed entries are soft-deleted, but re-adding restores the same entry. Goal revisions preserve targets independently. Full production build, migration rehearsal, browser and live authorization tests are not performed here. TypeScript passed with regenerated Prisma client using archived dependencies; the Linux schema engine download was blocked, so generation used the available WASM client generator with a schema-engine path override. Run normal commands locally.
