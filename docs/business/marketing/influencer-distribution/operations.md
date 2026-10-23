# Operations: running the programme month to month

Status: designed, not launched (2026-10-22). Internal. The creator-facing commitments are in [letter-of-engagement.md](letter-of-engagement.md); this file is how we keep them.

## Product requirements before the first code is issued

The programme does not work on a spreadsheet alone. These must exist in the product, and they belong in the plans folder when scheduled:

1. **Referral code field at checkout** for the paid plan, validated against a codes table (code, owner, tier, lead if any, status, created, deactivated).
2. **Attribution stored on the subscription**, not the user, set once at first paid checkout and never changed.
3. **First-month discount** applied by the code, 40%, once per subscription.
4. **Payments ledger per code**: every payment, refund and chargeback with the subscription's code, amount paid, tax, currency and date. Commission is computed from this ledger, never from sign-up counts.
5. **Monthly report per code**: commissionable payments in the month, commission by tier, clawbacks, net payout.
6. **Code deactivation** that stops new redemptions immediately while keeping existing attributions for payout.

## Issuing a code

- Lead influencer: signed letter of engagement with Schedule → create code (short, memorable, the creator's handle if free) → send the welcome pack (the letter, [content-guidelines.md](content-guidelines.md), the sign-up link, the tracker link, the Payout Date).
- Sub-influencer: written nomination from the lead → sub signs the letter (sub tier, lead named in the Schedule) → create code with `lead` set → welcome pack to the sub, confirmation to the lead.
- A creator has one active code. A compromised or leaked code is replaced; attributions move to the new code.

## The monthly cycle

| When | What |
| --- | --- |
| Throughout the month | Creators post and log video URLs in the shared tracker within 48 hours of posting |
| 1st to 3rd of the next month | Count the previous month's videos per creator against the quota and the type mix; note carry-forward (see below); check disclosure and the forbidden list on a sample |
| 1st to 5th | Pull the previous month's payments ledger per code; compute commission, deduct clawbacks, convert currency if needed |
| By the 7th | Send each creator a statement: subscribers paying, commissionable payments, rate, clawbacks, net payout, quota status |
| Payout Date (default: last business day of the month) | Pay by bank transfer to the account in the Schedule; keep the remittance record |

So payouts on a given Payout Date cover the previous calendar month. The statement goes out before the money so a creator can dispute it; disputes are resolved before the next cycle, and a corrected amount goes in the next payout.

## Quota, carry-forward and the right to terminate

- Quota is 6 videos a month that meet [content-guidelines.md](content-guidelines.md).
- If a month ends short, the shortfall is **brought forward**: next month's quota is 6 plus the shortfall. Tell the creator in the statement.
- If the carried quota is also missed, or any forbidden act occurs, Storelah may terminate with 2 weeks' written notice. The final month runs to the end of that notice period, and final payout is computed as in the termination SOP below.
- Commission is never withheld for a quota miss on its own; the consequence of a miss is carry-forward and, if repeated, termination.

## Termination SOP (either side)

1. **Notice** in writing (email to the addresses in the Schedule), 2 weeks before the end date. The end date is the last day of the notice period.
2. **Deactivate the code** for new redemptions on the day notice is received. Existing referred subscriptions stay attributed.
3. **Wait to the end date.** Payments received up to and including the end date are commissionable; payments after it are not.
4. **Final payout**: computed within 7 days after the end date, covering everything not yet paid, less clawbacks, and paid on the next Payout Date or within 30 days of the end date, whichever is sooner. Storelah must clear everything owed before the agreement is treated as closed.
5. **Close**: confirm in writing that the account is settled, remind the creator of the confidentiality terms that survive, and remove them from the tracker.

If a creator stops without giving notice (no notice, code abandoned, videos removed), payments due are **held** until notice is given and the SOP is followed from step 1. We do not keep the money; we hold it until the process runs. Payments held beyond 90 days are paid out anyway after a reconciliation, so the hold is leverage for process, not forfeiture.

## When the Term ends naturally (8 months)

Treat the Term end date as the end date in the SOP from step 2. Renewal, if we want it, is a new letter.

## Records to keep

For each creator: the signed letter and Schedule, the code and its history, monthly statements, remittance records, the video log, any notices. Keep them for 7 years for tax and audit.
