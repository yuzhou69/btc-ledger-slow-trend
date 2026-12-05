# Strategy: slow-trend BTC ledger bot

## The scoring reality

Score = final BTC × (1 − worst drawdown). Losing less matters exactly as much as
gaining more, and every trade pays 0.3% each way (0.6% a round trip), which is about
two 15-minute candles of typical movement. The house momentum baseline trades 440 times
on the practice window and finishes at 0.788 BTC despite the assets rising ~7–10%
against BTC — fees and whipsaw eat it alive. So this bot trades rarely, only with a
slow, confirmed trend behind it, and lets the rest of the window sit in BTC.

## The rule, per asset (ETH, SOL, RAY independently)

- Keep the closes. After 144 candles (36 h) of history plus a 48-candle (12 h) slope
  window, compute the 144-candle moving average and whether it rose over the last
  48 candles.
- **Buy** 40% of total holdings when the close is above the average by 0.5% **and**
  the average itself is rising. Both conditions must hold: price above a rising
  average is a trend, price above a falling average is a bounce.
- **Sell** 100% (the whole position) when the close falls below the average by 0.5%,
  or on a 3% trailing stop from the best close since entry, whichever comes first.
- Otherwise hold. No pyramiding, no second entry while holding, no trading in the
  warmup (first 193 candles).

## Why this shape

- The final window is a different 3-day regime from the practice window, so the bot
  must not depend on the practice window's direction. In a falling market the average
  falls, the slope condition blocks entries, and the bot stays in BTC near 1.0. In a
  choppy market the 36 h average barely moves and the 0.5% band filters the noise.
- All comparisons are exact integer (BigInt) arithmetic on the pBTC prices; no float,
  no clock, no randomness. The same lines always give the same answers, so the two
  runs the grader does agree.
- The bot tracks its own BTC balance and quantities the way the replay does, so it
  knows whether a buy would be rejected for insufficient BTC. One subtlety: the replay
  fills every pending order at the next step's open, before any line of that step is
  sent, so an order decided on the previous step has already filled by the time the
  next line arrives — its spend is already gone and its sell's proceeds are counted at
  the latest close, with 5% headroom on the buy. An order decided on this very step
  counts only as waiting. A sell asks for 100% of holdings' worth, which the replay
  caps at the whole position.

## Measured results (practice window 2026-12-01..04, 288 steps)

- This bot: score **1.0431 BTC**, final **1.0612 BTC**, worst drawdown **1.71%**,
  **4 trades**, 0 rejected decisions. (Local grader, `--driver process`; the local
  backtester reproduces the harness's own ledger to the pBTC on the house baselines.)
- House momentum baseline on the same window: score 0.6209, final 0.7880, drawdown
  21.20%, 440 trades.
- Hold (no trades) scores 1.0000 but takes no prize: an entry needs at least one
  filled trade.

## Robustness checks (same code, no refitting)

- **Mirrored downtrend** (every price path inverted, a falling market): score 0.9789
  — the bot loses ~2%, it does not blow up.
- **Noise** (±0.1% uniform jitter on every candle, 4 seeds): score 1.0350–1.0446.
- **Parameter plateau**: S 120–144, entry band 0.2–0.5%, trailing stop 2–3% all score
  1.02–1.04 on the practice window; nothing here is a sharp peak.

## Known limitation

If an asset misses a candle at a step (a gap), its pending order is rejected by the
replay and the bot only learns that when the asset's next line arrives; until then its
spendable-balance estimate may count proceeds that never came. The practice window has
no gaps, and the rules say a final window with any asset missing more than 2% of its
steps is not graded at all.
