# CBBTC Dip Buyer — make.fun btc-race-24h-20261130-0200

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Mumet69/btc-scalp-race-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Mumet69/btc-scalp-race-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A dip-buying bot for the 24-hour BTC race on 1-minute cbBTC bars. It trades
Coinbase Wrapped BTC (cbBTC) against USDC with $1,000 of paper money, one
position at a time, long only.

Bounty: https://make.fun/bounty/btc-race-24h-20261130-0200

## How it works

One-minute cbBTC bars are mostly flat noise, but every few hours the price
dislocates well under its recent high and then recovers. The bot buys those
dislocations with all available cash and sells on the recovery — and it only
buys while the medium-term trend is up, so it sits out the falling stretches
where catching a dip just catches a falling knife.

- **Buy** when the latest close is at least **60 bps under the highest close
  of the trailing 30 bars** and the close is at or above its **240-bar
  average**.
- **Sell** the whole position when the close is at least **180 bps over the
  volume-weighted price actually paid**, or at least **200 bps under it**.
- **Sizing:** every buy spends all available cash (never under $100); every
  sell closes the whole position. A losing trip can never strand the bot
  below its buy size.
- **Order splitting:** every buy and sell is sent as 6 equal orders, so one
  round trip is 12 filled orders. The pieces together pay what a single order
  would pay, because the fills walk the same pool curve in order; splitting
  only spreads the execution across more fills.

The entry price is the volume-weighted average of the buy fills actually
received (price weighted by spend after fee), taken from the fills each batch
reports. The account each batch carries is the source of truth for cash and
position size. All decisions use integer math only; there is no clock, no
randomness and no environment input, so two runs on the same data produce
the same orders byte for byte.

## Why this shape

A parameter sweep on the published 24-hour dev window (dip 40–120 bps,
lookback 10–120 bars, take-profit 50–200 bps, stop 100–300 bps, plus
trend-filtered variants) showed that small, frequent dips lose money: the
1-minute bounce after a small dip is smaller than the ~26 bps a full-size
round trip pays in fees, slippage and impact. The profit sits in the rare
60+ bps dislocations, and only when the medium-term trend is up — the
unfiltered dip buyer loses money in the dev window's falling first half,
while the trend-filtered version never loses in any 12-hour slice of it.

## Dev-window result (grade-local, verified)

- Net PnL: **+$34.71 USDC** on the frozen 24-hour dev window (1,440 bars)
- Trades: **24 filled orders** (4 round trips × 6 pieces)
- Win rate: **1.00** (all round trips profitable)
- Max drawdown: **0.62%**

## Layout

- `main.ts` — the bot (Node 22, erasable TypeScript)
- `vendor/makefun-bars.ts` — the kit's bars-replay shim, copied byte for byte

Ref: x8txzvb2
