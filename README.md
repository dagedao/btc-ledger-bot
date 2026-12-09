# btc-ledger-bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/dagedao/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/dagedao/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A deterministic trading bot for the [BTC Ledger](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) competition on make.fun: it starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, scored on final BTC × (1 − worst drawdown).

## Strategy

Slow 12-hour momentum with protective stops — see [STRATEGY.md](STRATEGY.md):

- **Enter** 20% of holdings when an asset's 12-hour log return crosses above +1.5%.
- **Exit** 100% when that return crosses back below −0.2%, or on a 5% trailing stop, or a 3% hard stop under the entry fill.
- **Fallback:** if no trade has filled by step 216, buy 20% of the strongest asset, so the entry always clears the one-trade bar.

## Run it

```sh
node main.ts
```

`main.ts` is a single file, Node 22 built-ins only. It reads one JSON candle line per line on stdin and writes exactly one JSON decision (`{"action":"hold"}`, `{"action":"buy","pct":20}` or `{"action":"sell","pct":100}`) per line on stdout, then exits at end of input. No network, no randomness: two runs on the same candles give identical decisions.

## Practice-window result

Graded locally with the kit's own grader on the frozen Dec 1–4 practice window:

- **Score 1.018606 BTC** — final 1.031099 BTC, worst drawdown 1.21%, 7 trades, 0 of 864 decisions rejected.

---

<sub>Entered on [make.fun](https://make.fun/?ref=hbm07qwe&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
