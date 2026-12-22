# Kaizy · Tamil Nadu pilot review
22 December 2026 · Decision — keep statewide promotion on hold.

## Customer and worker journeys

| Area | Change | Remaining acceptance check |
|---|---|---|
| Home and discovery | City or GPS selection, Tamil toggle and search aliases, touch navigation, browser zoom, reduced motion, responsive results, no minimum rating gate | Test 320 and 390 px widths, 200% zoom, desktop keyboard order, Tamil wrapping, denied GPS, offline and slow network on devices. Map attribution must remain visible. |
| Sign-in | Resume original booking URL and query, reload server session, require a skill at worker signup | Test both roles on dedicated accounts. Nine legacy accounts lack passwords. Add verified account recovery, delivery monitoring and abuse limits before onboarding them. |
| Profile | Use submitted comments, recalculate review distribution from displayed reviews and remove synthetic praise | Check pricing with actual workers. Never advertise a guaranteed arrival time. |
| Scheduling | One address and time confirmation flow, only alert the chosen worker, no automatic acceptance or deposit claim | Confirm schedule in India time on both devices. Add atomic worker slot exclusion for simultaneous requests and idempotency for retries. Restore optional attachments with durable uploads. |
| Dispatch | Worker dashboard polls authenticated alerts and uses their IDs and remaining lifetime. Customer waits for server confirmation. | Test offline worker, simultaneous accept and cancel, declined alert, reload, expired request and notification delivery. Confirm field devices can receive alerts in background. |
| Tracking | Check assigned worker and booking parties, use booked destination and customer code, persist timestamps against live schema | Verify real devices from departure through arrival, OTP, work, quote, settlement and review. Check tracking and lifecycle consistency during a dropped connection. |
| Payments | Existing automated capture checks cover mismatched order, amount, currency and refunds | Reconcile estimates, visit fees, quotes, commissions and settlement. Test provider sandbox, webhook retries, cash, cancellation and refunds before accepting money. |
| Data | Avoid caching private pages, server component payloads and API responses | Audit remaining direct table readers and move to authenticated APIs. Verify row policies, role grants and worker location precision before launch. |

The code review and isolated tests do not establish that an actual customer and worker completed a job. No launch messages or payment transactions were initiated.

## Coverage and rollout

The 20 km discovery query returned five profiles around Coimbatore and zero around Chennai. These are database results. Confirm worker identity, activity and willingness to serve before advertising. City centres are for browsing. The selected service location is required again for dispatch within 10 km. Six city shortcuts plus GPS do not establish district coverage.

1. Start with one Coimbatore neighbourhood. Verify availability by trade and time window, run supervised test jobs, confirm support ownership and rollback, then open a limited pilot.
2. Recruit supply first in Chennai and other districts. Track each district, trade and time window separately. Show an honest empty state where supply is absent.
3. Expand only after reviewing search-to-request conversion, acceptance within the alert window, completion, cancellation reasons, support response and payment reconciliation. Measure zero-result searches by coarse area without storing raw coordinates in marketing analytics.
4. Complete Tamil copy for onboarding, address correction, booking, tracking, help, terms and payment. Validate with Tamil-speaking customers and workers.

## Pilot copy for review

**Customer** · வீட்டில் குழாய் கசிவா? Kaizy-ல் உங்கள் பகுதியைத் தேர்வு செய்து அருகிலுள்ள பிளம்பர்களைப் பாருங்கள். பணியாளர் ஏற்றதும் பதிவு உறுதியாகும்.

**Worker** · கோவையில் வேலை தேடும் எலக்ட்ரீஷியனா? Kaizy-ல் உங்கள் திறனைப் பதிவு செய்து, வேலை செய்யத் தயாராக இருக்கும்போது ஆன்லைனில் வருங்கள்.

Use locality-specific campaign links and track completed jobs per acquisition source. Review weekly before spending on wider promotion.
