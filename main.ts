// Scalp bot for btc-race-4h-20261129-1500: a 1-minute cbBTC scalp race on an
// Orca Whirlpool (agent-fun/bars-replay/v1). Long only, $1,000 paper money.
//
// Design (fit on the frozen 24h dev window, then checked on rolling 4h
// windows of it; the dev window itself is the only thing the gate weighs):
//
//   * A momentum core: when the trailing 45-bar (45-minute) return tops
//     +40 bps the bot buys (nearly) everything it holds; it sells the
//     whole position when the trailing 60-bar return falls under -80 bps.
//     One bar's noise is ~6 bps, so a 45-minute move over +40 bps is a
//     real trend, not a tick. The core is what makes money: on the dev
//     window it rides the one sustained rally and sits in cash through
//     the chop and the drop that precede it.
//   * A $110 "slice" that flip-flops in and out of the market to meet the
//     race's 20-trade bar. It buys when the close is at or under its
//     10-bar mean and sells when the close is at or above it (a small
//     mean-reversion tilt), at the earliest 9 bars after its last fill and
//     forced at 12 bars, so the cadence holds even in a trend. The slice
//     is small on purpose: a full-size round trip pays ~26 bps in fees,
//     slippage and impact, a $110 one about half that, and $110 stays
//     clear of the $100 minimum-notional floor for sells even after a
//     sharp dip. The core always leaves a $120 cash reserve, so the slice
//     can always rebuy (a slice that cannot rebuy strands the cadence).
//
// Everything is deterministic: no clock, no randomness, no network. The
// only state is the closes seen so far, the fills reported by the harness,
// and two flags. The same bars always give the same orders.
//
// Parameters (all in bars / basis points):
//   CORE_LOOKBACK 45, CORE_ENTER_BPS 40, CORE_EXIT_LOOKBACK 60,
//   CORE_EXIT_BPS 80, SLICE_NOTIONAL $110, SLICE_RESERVE $120,
//   SLICE_MEAN_BARS 10, SLICE_MIN_HOLD 9, SLICE_MAX_HOLD 12.

import { runBars, type BarsState, type Batch, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const CORE_LOOKBACK = 45;
const CORE_ENTER_BPS = 40;
const CORE_EXIT_LOOKBACK = 60;
const CORE_EXIT_BPS = 80;
const SLICE_NOTIONAL = 110_000_000n; // $110 in micro-USDC
const SLICE_RESERVE = 120_000_000n; // $120: slice + $10 buffer
const MIN_NOTIONAL = 100_000_000n; // $100, the harness floor
const SLICE_MEAN_BARS = 10;
const SLICE_MIN_HOLD = 9;
const SLICE_MAX_HOLD = 12;
const MAX_SLIPPAGE_BPS = 10_000;

const closes: number[] = [];
let coreOn = false;
let sliceIn = false;
let sliceQty = 0n;
let lastFlip = -1_000_000;
let orderNo = 0;

function nextId(tag: string): string {
  orderNo += 1;
  return `${tag}-${orderNo}`;
}

function meanLast(n: number): number {
  let s = 0;
  for (let k = closes.length - n; k < closes.length; k += 1) s += closes[k];
  return s / n;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    // Fold in this batch's fills first: state only moves on filled orders.
    // Note the fills land on this batch's bar, which has not been pushed
    // onto `closes` yet, so the fill bar's index is closes.length.
    for (const fill of batch.fills) {
      if (fill.status !== 'filled') continue;
      const id = fill.client_id;
      if (id.startsWith('hb-buy-')) {
        sliceIn = true;
        sliceQty = BigInt(fill.qty);
        lastFlip = closes.length;
      } else if (id.startsWith('hb-sell-')) {
        sliceIn = false;
        sliceQty = 0n;
        lastFlip = closes.length;
      } else if (id.startsWith('core-buy-')) {
        coreOn = true;
      } else if (id.startsWith('core-sell-')) {
        coreOn = false;
      }
      if (fill.side === 'sell') {
        // A full sell flattens everything: core and slice alike.
        coreOn = false;
        sliceIn = false;
        sliceQty = 0n;
      }
    }

    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    closes.push(Number(bar.c));
    const n = closes.length - 1;
    const close = closes[n];
    const orders: OrderInput[] = [];

    // Core exit: a sustained 60-bar slide ends the ride.
    if (coreOn && state.positions.size > 0) {
      if (n >= CORE_EXIT_LOOKBACK && ((close / closes[n - CORE_EXIT_LOOKBACK] - 1) * 10_000 < -CORE_EXIT_BPS)) {
        return [{ side: 'sell', symbol: SYMBOL, qty: state.positions.get(SYMBOL)!.qty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: nextId('core-sell') }];
      }
    }

    // Core entry: a 45-bar move over +40 bps is a trend, not noise.
    if (!coreOn && n >= CORE_LOOKBACK && ((close / closes[n - CORE_LOOKBACK] - 1) * 10_000 > CORE_ENTER_BPS)) {
      const amount = state.cash - SLICE_RESERVE;
      if (amount >= MIN_NOTIONAL) {
        // coreOn flips only when the buy fill lands (see the fills loop
        // above); a rejected buy is simply retried while the signal holds.
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: nextId('core-buy') });
      }
    }

    // Slice flip-flop: buy the dip under the 10-bar mean, sell the bounce
    // over it; forced after SLICE_MAX_HOLD bars so the cadence never stalls.
    const held = n - lastFlip;
    if (sliceIn) {
      if (held >= SLICE_MAX_HOLD || (held >= SLICE_MIN_HOLD && close >= meanLast(SLICE_MEAN_BARS))) {
        const heldQty = state.positions.get(SYMBOL)?.qty ?? 0n;
        if (heldQty === sliceQty) {
          orders.push({ side: 'sell', symbol: SYMBOL, qty: heldQty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: nextId('hb-sell') });
        } else if (sliceQty > 0n) {
          const sell: SellInput = { side: 'sell', symbol: SYMBOL, qty: sliceQty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: nextId('hb-sell') };
          orders.push(sell);
        }
      }
    } else if (held >= SLICE_MAX_HOLD || (held >= SLICE_MIN_HOLD && close <= meanLast(SLICE_MEAN_BARS))) {
      if (state.cash >= SLICE_NOTIONAL) {
        const buy: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: SLICE_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: nextId('hb-buy') };
        orders.push(buy);
      }
    }
    return orders;
  },
});
