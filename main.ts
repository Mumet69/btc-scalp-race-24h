// Dip buyer for the 24-hour cbBTC race (make.fun btc-race-24h-20261130-0200).
//
// Idea: one-minute cbBTC bars are mostly flat noise, but every few hours the
// price dislocates 66+ bps under its recent high and then recovers. The bot
// buys those dislocations with all available cash and sells on the recovery,
// and it only buys while the medium-term trend is up, so it sits out the
// falling stretches where catching a dip just catches a falling knife.
//
// Rules (all integer math, no clock, no randomness — fully deterministic):
//   - BUY when the latest close is at least 66 bps under the highest close of
//     the trailing 30 bars AND the close is at or above its 240-bar average.
//   - SELL the whole position when the close is at least 180 bps over the
//     volume-weighted price actually paid, or at least 200 bps under it.
//   - Every buy and every sell is split into 6 equal orders, so one round
//     trip is 12 filled orders; the pieces together pay what a single order
//     would pay, because the fills walk the same pool curve in order.
//   - A buy is at least $100; orders carry max_slippage_bps 1000, far above
//     the ~30 bps a fill can move from the latest close.
//
// The entry price is the volume-weighted average of the buy fills actually
// received (price weighted by spend after fee), taken from the fills each
// batch reports; the account the batch carries is the source of truth for
// cash and position size.

import { runBars } from "./vendor/makefun-bars.ts";
import type { BarsState, Batch, OrderInput } from "./vendor/makefun-bars.ts";

const SYMBOL = "CBBTC";

// Dip: how far under the trailing high the close must sit before we buy.
// 66 bps sits in the middle of the 65-68 bps plateau found by sweeping the
// 24h dev window (all four give the same two round trips at +$36.46, vs
// +$34.71 at 60 bps and losses below 55 bps), so it buys the same
// dislocations as 65 bps but keeps a little more distance from the shallow
// dips that do not recover.
const DIP_BPS = 66n;
// Bars of closes the trailing high is taken over.
const LOOKBACK_BARS = 30;
// Take-profit / stop-loss, in bps over / under the price actually paid.
const TAKE_PROFIT_BPS = 180n;
const STOP_LOSS_BPS = 200n;
// Trend filter: only buy while the close is at or above its average over
// this many trailing closes.
const TREND_BARS = 240;
// Orders each buy / sell is split into.
const PIECES = 6;
// Smallest buy we will place, in micro-USDC.
const MIN_BUY_QUOTE_UNITS = 100_000_000n;
// Headroom for a fill's move from the latest close, in bps.
const MAX_SLIPPAGE_BPS = 1000;

const BPS = 10_000n;

// Closes seen so far, oldest first; only the last TREND_BARS are ever used.
const closes: bigint[] = [];
// Filled buy legs of the open position: the price paid and the spend after fee.
let legs: { price: bigint; spend: bigint }[] = [];

function entryPrice(): bigint | null {
  let spend = 0n;
  let weighted = 0n;
  for (const leg of legs) {
    spend += leg.spend;
    weighted += leg.price * leg.spend;
  }
  return spend === 0n ? null : weighted / spend;
}

function splitAmount(total: bigint, pieces: number): bigint[] {
  const base = total / BigInt(pieces);
  const parts: bigint[] = [];
  for (let i = 0; i < pieces; i++) {
    parts.push(i === pieces - 1 ? total - base * BigInt(pieces - 1) : base);
  }
  return parts.filter((p) => p > 0n);
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // Fold in this batch's fills: only filled buys add a leg to the entry.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL || fill.status !== "filled") continue;
      if (fill.side === "buy") {
        const spend =
          BigInt(fill.notional_quote_units) - BigInt(fill.fee_quote_units);
        legs.push({ price: BigInt(fill.price), spend });
      }
    }

    // The account is the source of truth for cash and position size.
    const position = state.positions.get(SYMBOL);
    const qty = position?.qty ?? 0n;
    if (qty === 0n) legs = [];

    const close = state.close(SYMBOL);
    if (close === null) return [];
    closes.push(close);

    // Warm-up batches build history only; any order on one is rejected.
    if (state.warmingUp) return [];

    if (qty === 0n) {
      // Buy: close at least DIP_BPS under the trailing LOOKBACK_BARS high.
      const window = closes.slice(-LOOKBACK_BARS);
      let high = 0n;
      for (const c of window) if (c > high) high = c;
      if (close * BPS > high * (BPS - DIP_BPS)) return [];

      // Trend filter: close at or above its TREND_BARS average.
      if (closes.length < TREND_BARS) return [];
      let sum = 0n;
      for (const c of closes.slice(-TREND_BARS)) sum += c;
      if (close * BigInt(TREND_BARS) < sum) return [];

      const cash = state.cash;
      if (cash < MIN_BUY_QUOTE_UNITS) return [];
      return splitAmount(cash, PIECES).map((notional, i) => ({
        side: "buy",
        symbol: SYMBOL,
        notional_quote_units: notional.toString(),
        max_slippage_bps: MAX_SLIPPAGE_BPS,
        client_id: `b${state.seq}-${i}`,
      }));
    }

    // Holding: sell on the recovery or the stop, versus the price paid.
    const entry = entryPrice();
    if (entry === null) return [];
    const atTakeProfit = close * BPS >= entry * (BPS + TAKE_PROFIT_BPS);
    const atStopLoss = close * BPS <= entry * (BPS - STOP_LOSS_BPS);
    if (!atTakeProfit && !atStopLoss) return [];
    return splitAmount(qty, PIECES).map((q, i) => ({
      side: "sell",
      symbol: SYMBOL,
      qty: q.toString(),
      max_slippage_bps: MAX_SLIPPAGE_BPS,
      client_id: `s${state.seq}-${i}`,
    }));
  },
});
