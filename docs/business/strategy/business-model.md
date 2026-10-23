# Business model

Status: planned, not collecting payments (2026-10-22). Pricing was not fixed when the positioning council ran ([../marketing/business-strategy-audit.md](../marketing/business-strategy-audit.md) assumed freemium with a paid tier); this file is the first place it is written down. Change it here first, then the referral examples.

## What is sold

One consumer subscription. The free tier exists to fill the database (capture is never a token cost, see [positioning.md](../marketing/positioning.md)); the paid tier is what makes the database useful to AIs.

| Tier | Price | What it includes (plan) |
| --- | --- | --- |
| Free | RM 0 | Build mini-apps, capture by voice and text, basic views; limits on records or captures to be set |
| Paid | USD 5 a month, about RM 20.50 | Everything in free, higher limits, camera capture, and MCP access for any AI once it ships |

Conversion used in this folder: RM 4.10 per USD, the mid-September 2026 rate reported by [30rates](https://30rates.com/usd-to-myr-today-forecast-dollar-to-malaysian-ringgit) and [Long Forecast](https://longforecast.com/usd-to-myr-forecast); live rates around then were 4.07 to 4.10 ([xtransfer](https://www.xtransfer.com/tools/en/exchange-rate/usd-to-myr), [valutafx 2026-08-03](https://www.valutafx.com/history/usd-myr-2026-08-03)). Re-check before fixing the RM price list.

## Who buys

People in Malaysia and Singapore who already use more than one AI and are tired of re-explaining themselves to each one (the Target Customer in the audit). They pay once two or more AIs read from their Storelah; before MCP ships, the paid tier has to stand on capture and views alone, which is why launch pricing should be soft (the 40% first-month referral discount does this) rather than cheap for everyone.

## Revenue and what it costs

Per paying subscriber, per month, at RM 20.50:

| Line | Amount | Note |
| --- | ---: | --- |
| Subscription revenue | RM 20.50 | RM 12.30 in a referred subscriber's first month (40% off) |
| Referral commission, lead-referred | RM 3.08 | 15% of the amount paid |
| Referral commission, sub-referred | RM 3.08 | 10% to the sub-influencer plus 5% to their lead; same total as a lead referral |
| Payment processing | about RM 1.00 to RM 1.40 | Stripe-style 3% to 4% plus a fixed fee; confirm with the chosen processor |
| AI inference (capture, extraction, STT) | to be measured | See [../../ai/providers-and-keys.md](../../ai/providers-and-keys.md) for the providers; cost per capture is the number to measure before launch |
| Hosting and storage | to be measured | Railway plus MinIO, see [../../setup/railway.md](../../setup/railway.md) and the 10k-user scenario in `architecture/` |

The referral programme never costs more than 15% of referred revenue plus the one-time 40% first-month discount, whichever tier the code came from. A referred subscriber who stays 6 months pays RM 114.80 and costs RM 17.22 in commission, or 15%. Compare that with any paid-ads cost per paying subscriber before scaling either channel.

## Numbers to track from day one

- Paying subscribers, and the share that came through a referral code.
- Months retained per paying subscriber (the referral examples assume 6).
- Share of paying users who connect at least one AI once MCP ships, and their retention against unconnected users (the VC's asks in the audit).
- Commission paid as a share of referred revenue, which should stay at or under 15%.

## Decisions still open

Listed in [../README.md](../README.md) so they live in one place.
