RARIFY — FLIGHT RECALL UPDATE

Baseline: Beverage-judging-staging.zip (December 14), plus the December 15 Rarify-Judge-Home-Screen.zip. The latter contains the consolidated latest admin, moderator and judge screen files available in the saved project. This is a change bundle, not a complete site. No credentials or config changes included.

WHAT CHANGES
- Moderator: Recall flight button on a released or partially released flight; confirmation displays already-submitted scorecard count, optional reason and all assigned panels. No scores are removed. Re-release restores the original released panel assignments (no change to timestamps). A previously partial release can be completed using the ordinary Release button afterward.
- Judge: full pause dialog when a recall is received; active wine and scoring draft retained. Home lists recalled flights with pause status, not as active/closed flights. Back to flights remains possible. On re-release, the dialog closes and scoring resumes.
- Admin: recalled status displayed in the released/locked list. Recalling does not unlock flight setup or allow wine/panel edits; a separate correction/reset process would be required for structural changes.
- Supabase: additive migration with event-scoped, staff-only recall/release RPCs and a trigger on final score submission writes. Existing drafts and submissions remain unchanged. A stale client that attempts a new write while recalled receives FLIGHT_RECALLED; the draft remains available. Recall and score writes are ordered via flight-row locks; final scores accepted before the recall transaction are retained.
- Online notifications use the existing realtime/10-second foreground polling, with an additional flights subscription. Offline judges cannot receive a live notification during their disconnection. Their draft backup still works. No promise of a direct push notification or exact delivery time is made.
- The optional reason is stored with the recalled flight and is readable by authorized flight readers. Do not put sensitive information there. It is cleared on re-release; no permanent recall history was requested.

INSTALL ON STAGING FIRST
1. Back up/commit your current staging checkout. Ensure both the database and Netlify site are pointing at the staging environment, not production. This bundle is based on the archived December 14/15 files rather than a live Git checkout.
2. In Supabase staging SQL Editor, run database/08-flight-recall.sql. It is transactional and additive; it expects the existing schema (flights, flight_panels, event_members, score_submissions) and Supabase roles. It does not delete data, rewrite submit_wine, or alter existing release timestamps.
3. Apply frontend-recall.patch to the root of the staging checkout. Use git apply --check /absolute/path/to/frontend-recall.patch first, then git apply /absolute/path/to/frontend-recall.patch. If context has changed, STOP and merge the specific changes into your newer files; do not blindly overwrite newer work. The included replacement copies can be used only if your source matches the December 15 baseline. Changed files: moderator/app.js, moderator/styles.css, judges/app.js, judges/index.html, judges/styles.css, admin/app.js.
4. Deploy staging and verify the acceptance tests below. When all pass, commit the same reviewed changes and run the SQL migration on production before deploying its frontend. No production changes have been made by this package.
5. If the frontend is reverted, the database recall guard remains active. Before rolling back frontend code, re-release any recalled flights through the staging/production moderator controls as appropriate. Do not drop the guard while a flight is paused.

STAGING ACCEPTANCE TESTS
Use a test event, two distinct panels assigned to the same flight, an unrelated released flight and at least one confirmed submission. Record the counts of score_drafts and score_submissions before/after each relevant step.
- Moderator cancels recall confirmation: no status change.
- Moderator recalls entire flight: both panels show pause; unrelated flight unaffected. Prior confirmed score unchanged.
- Judge is midway through scoring when recall arrives: pause modal appears, draft remains; re-release resumes the same wine and scores. Judge on home sees pause card; home remains usable.
- Judge is offline and continues scoring: no alert until connection and status refresh. Submit while recalled: database rejects, draft remains, no new final record. Re-release then submit once; verify one evaluation with correct exact scores.
- Judge closes/reopens the browser while flight recalled: pause card appears and local draft remains; re-release, open wine and verify scores. Repeat iOS/Android offline tests.
- Simultaneous submit and recall: submit that committed before recall remains; no final write after recall is committed. Repeat with multiple judges; confirm no new duplicates or missing data.
- Verify a judge account cannot call recall_flight/resume_recalled_flight, a moderator cannot act on a different event and a non-released flight cannot be recalled. Check normal release flow remains unchanged.
- Admin shows recalled (locked), then released (locked); moderator confirms counts and reports remain unchanged.
- Verify actual realtime / poll timing; allow up to normal poll interval plus request time if realtime isn't enabled. If needed, review realtime publication for flights but polling should remain fallback.
- Verify normal non-recalled flight score submission and ordinary report calculations.

VALIDATION IN THIS PACKAGE
- Node syntax checks: all 3 changed JS modules and browser regression script passed.
- Node state test (node tests/recall-state-test.mjs from extracted update folder): passed on actual source functions. Checked paused / current / closed flight selection, pause dialog state, existing draft, receipt preservation and return to active wine.
- Compared original localStorage cache and persistDraft implementation to the updated code: identical.
- Browser end-to-end mock test included (node tests/recall-browser-test.mjs /path/to/merged/project with Playwright installed); could not execute here because Chromium executable unavailable.
- Live SQL and actual Supabase RPC behavior have NOT been tested in this environment. Validate on staging before use. This is not a production-ready deployment confirmation.
