# 2026-12-02 — Daily capture scheduler correction (production)

## Finding
Monthly/period snapshot at 16:00 BRT was published for 15 owners (265 resolved, 91 positive, 6 nonpositive). Daily 2026-12-01 had only an early snapshot (5 resolved, 2 positive); no daily 2026-12-02 snapshot. Nine failed current-day jobs from 12:05 to 16:05 BRT showed group and owner:23 HTTP 422, remaining 16 tasks pending. The daily scheduler job 10 (clickdesk-official-current-day, 5,35 * * * *) still called public.enqueue_clickdesk_capture, unlike production edge v17 which uses enqueue_clickdesk_resolved_capture_v3.

## Executed correction
At 16:21 BRT, after a rolled-back SQL test, changed only the function reference in cron.job 10 via cron.alter_job; preserved schedule, registry query, timezone and active flag. Old call occurs exactly once. No deployment, secret change, or change to the monthly job, telephone, CSAT rules, ranking, Vision 360 or neutral reviews.
- Replaced public.enqueue_clickdesk_capture( with public.enqueue_clickdesk_resolved_capture_v3(
- Used existing v3 enqueue to request 2026-12-01 and 2026-12-02 independently, exact current roster (15 owners).
- Jobs: eccdd179-4036-4c03-8c43-790c1adfdc11 and 6df6dafa-1993-41a1-b9b8-bce0db38390d. Each has 3 tasks, no owner_ids query parameters. Existing worker handles publication.
- Both were pending at 16:21:10 BRT; actual publication and daily/monthly reconciliation still require confirmation.
- November previously reconciled 450 daily rows, 15 owners, 2927 resolved and exact positive/nonpositive counts. No recomputation required.

## Follow-up
Verify publication and exact reconciliation (daily sums vs period per owner), distinguish current day in progress from completed day. Daily/period snapshots may be taken at different moments. Confirm final previous-day refresh after day rollover and that current-day scheduler does not overwrite approved historical data. Inspect misleading Recebidos labels in current UI: actual basis for November onward is resolved. Verify authenticated management/analyst views and podium consistency before any change in formulas. No new modules.
