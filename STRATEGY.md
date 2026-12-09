# STRATEGY.md — BTC Ledger bot

## Goal

Score = final BTC × (1 − worst drawdown). Both halves of that product matter: a bot
that rides alts up 10% but gives back 10% on the way down scores worse than a bot
that gains 3% and never draws down more than 1%. So this bot trades rarely, only on
a clear multi-hour trend, sizes positions small, and exits fast when the trend breaks.

## The signal

Per asset (ETH, SOL, RAY quoted in BTC) the bot keeps the last 48 closes — 12 hours
of 15-minute candles — and computes

    signal = ln(close / close 48 candles ago)

the asset's 12-hour log return against BTC. Fifteen-minute returns in these markets
are slightly mean-reverting (lag-1 autocorrelation ≈ −0.13 to −0.16 for ETH/SOL on
the practice window), so a one-candle momentum rule whipsaws and bleeds the 0.3%
fee on every round trip; the house momentum baseline scores 0.62 on the practice
window for exactly that reason. A 12-hour return filters out that noise and only
fires when the asset is genuinely trending against BTC.

## Entries

- **Enter** 20% of total holdings when the signal crosses above **+1.5%** (or is
  already above +1.5% at the first observation after the 48-candle warm-up).
  At most one position per asset, so at most 60% of holdings are ever invested and
  at least 40% stays in BTC. A buy is skipped when the tracked BTC balance cannot
  cover its spend.
- **No entry** while the signal is flat or negative: the bot would rather sit in BTC
  than chase noise. On the practice window this means only 7 filled trades in 72 h.

## Exits (whichever comes first)

- **Trend exit:** the signal crosses back below **−0.2%** — the 12-hour trend has
  turned against the position. Sell 100% of the position.
- **Trailing stop:** the close falls **5%** below the highest close since entry.
  Sell 100%.
- **Hard stop:** the close falls **3%** below the entry fill price (the open of the
  candle after the buy was decided). Sell 100%.
- After a sell, the asset is not re-entered for **8 steps** (2 hours), to avoid
  buying straight back into the same downdraft.

All exits sell the whole position (pct 100), so a position that has shrunk under 20%
of holdings can always be closed.

## Fallback — the one-trade bar

An entry needs at least one filled trade to take a prize. If no buy has filled by
step 216 (54 hours in), the bot buys 20% of the asset with the strongest 12-hour
signal. In every scenario tested the normal rules trade well before step 216, so the
fallback is pure insurance: it costs nothing in normal windows and guarantees
prize eligibility in a window where no trend ever forms.

## Ledger mirror

The bot tracks its own state exactly as the ledger does, with BigInt arithmetic:
BTC balance, quantity per asset, pending orders and their fill prices. A buy decided
on a line fills at the next candle's open; the bot updates its position when that
line arrives (and treats a later line as a rejected order). Entry price is the fill
open; the trailing peak is the highest close since entry. Total holdings for sizing
are BTC plus positions at their latest closes, the same definition the ledger uses.

## Determinism

No randomness, no clock, no network, no I/O besides stdin/stdout. Signals are
`Math.log` of ratios of the exact integer prices, and stops are exact integer
comparisons, so two runs on the same candles give byte-identical decisions (the
local grader's L1 regrade reproduces the action log byte for byte).

## Practice-window result (Dec 1–4, 2026, kit's frozen dataset)

- Score **1.018606 BTC**, final **1.031099 BTC**, worst drawdown **1.21%**, 7 trades
  (RAY bought 72, sold 91, bought 129, sold 171; ETH, RAY, SOL bought 231–232 and
  held to the end), 0 of 864 decisions rejected.
- For comparison on the same window: hold = 1.0000, buy-and-hold 33% × 3 = 1.0544,
  house momentum baseline = 0.6209. Buy-and-hold wins this window because alts
  rose 7–10% against BTC with no real pullback; it was chosen against because on
  the mirrored (downtrend) window it scores 0.8220 while this bot scores 0.9777,
  and on a 1.5×-amplified crash window it scores 0.9679. The bot gives up some
  upside in a straight rally to keep its worst case near 0.97 instead of 0.82.

## Parameters

| Parameter | Value | Why |
|---|---|---|
| Lookback | 48 candles (12 h) | filters 15-min noise, still reacts within a day |
| Buy threshold | +1.5% 12 h log return | a real trend, not a bounce |
| Sell threshold | −0.2% 12 h log return | exit as soon as the trend turns |
| Position size | 20% of holdings | ≤60% invested, ≥40% BTC buffer |
| Trailing stop | 5% under peak close | lets winners run, caps give-back |
| Hard stop | 3% under entry fill | caps the loss on any single entry |
| Re-entry cooldown | 8 steps (2 h) | avoids immediate re-buy into a fall |
| Fallback step | 216 (54 h) | guarantees the one-trade bar |
