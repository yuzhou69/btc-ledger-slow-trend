# btc-ledger-slow-trend

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/yuzhou69/btc-ledger-slow-trend/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/yuzhou69/btc-ledger-slow-trend/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A slow-trend trading bot for make.fun's "BTC Ledger: Trade 3 Assets, Keep the Most BTC" bounty ($50 in USDC). It starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, scored on the BTC it keeps times (1 − worst drawdown). It buys 40% of holdings only when the close is above a rising 144-candle (36 h) moving average by 0.5%, and exits on a cross back below the average or a 3% trailing stop. See [STRATEGY.md](STRATEGY.md) for the full reasoning, measured results and robustness checks.

Practice window (2026-12-01..04): score 1.0431 BTC, final 1.0612 BTC, worst drawdown 1.71%, 4 trades, 0 rejected decisions. House momentum baseline on the same window: 0.6209.

## Run it

```sh
node main.ts
```

`main.ts` reads one JSON candle per line on stdin (`{"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}`, prices as integer strings in pBTC) and writes exactly one decision per line on stdout (`{"action":"hold"}` or `{"action":"buy","pct":40}` / `{"action":"sell","pct":100}`), then exits at end of input. Node 22.18 or later, no dependencies, no network, no randomness — the same lines always give the same answers.

---

<sub>Entered on [make.fun](https://make.fun/?ref=v641aqck&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
