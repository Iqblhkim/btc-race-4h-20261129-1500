[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/Iqblhkim/btc-race-4h-20261129-1500/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/Iqblhkim/btc-race-4h-20261129-1500/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

# BTC scalp race — 1-minute cbBTC bot

Entry for [btc-race-4h-20261129-1500](https://make.fun/bounty/btc-race-4h-20261129-1500)
("BTC scalp race on 1-minute bars", $100, top 50 paid).

A bot that trades Coinbase Wrapped BTC (cbBTC) on 1-minute Orca Whirlpool
bars with $1,000 of paper money. Long only, no leverage, no shorts.

## Strategy

Two parts, one position:

* **Momentum core.** When the trailing 45-bar return tops +40 bps the bot
  buys (nearly) everything it holds; it sells the whole position when the
  trailing 60-bar return falls under −80 bps. One minute's noise is ~6 bps,
  so a 45-minute move over +40 bps is a real trend. The core is what makes
  money: on the frozen 24-hour dev window it rides the one sustained rally
  and sits in cash through the chop and the drop that precede it.
* **$110 slice.** A small sub-position that flip-flops in and out to meet
  the race's 20-trade bar. It buys when the close is at or under its
  10-bar mean and sells when the close is at or above it (a small
  mean-reversion tilt), at the earliest 9 bars after its last fill and
  forced at 12 bars, so the cadence holds even in a trend. The slice is
  small on purpose: a full-size round trip pays ~26 bps in fees, slippage
  and impact, a $110 one about half that, and $110 stays clear of the
  $100 minimum-notional floor for sells even after a sharp dip. The core
  always leaves a $120 cash reserve, so the slice can always rebuy.

Everything is deterministic: no clock, no randomness, no network. The same
bars always give the same orders.

## Local grade (official kit, `grade-local --driver process`)

Dev window (24 h, 1,440 one-minute bars, frozen before the opening):

| metric | value |
|---|---|
| net PnL | **+$4.00** (dev gate: > $0 — passes) |
| trades | 130 (21–22 per 4-hour block; race bar is ≥ 20) |
| max drawdown | 1.20% (race bar is ≤ 25%) |
| fees | $6.42 |
| Sharpe | 0.01 |
| L1 reproduced | true (two runs, identical action logs) |

Rolling 4-hour windows of the dev data: median net PnL about −$1.80
(the slice's churn cost), +$8 to +$11 on windows that contain a strong
rally, max drawdown under 1% everywhere, 21–22 trades in every window.
So: this bot banks on the race window containing a rally. On a flat or
falling window it expects a small loss and no prize; on a rally window
the core rides it. That is the honest shape of it — a 4-hour scalp race
is mostly decided by whether the window trends, and no 1-minute signal
in this data beats ~26 bps of round-trip cost often enough to pretend
otherwise.

## Files

* `main.ts` — the bot (Node 22, erasable TypeScript, standard library only
  plus the vendored shim).
* `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  `sdk/makefun-bars.ts` protocol shim.

## Run it

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```

The kit is `btc-race-4h-20261129-1500-kit` (downloaded from
`https://make.fun/c/btc-race-4h-20261129-1500/kit`).
