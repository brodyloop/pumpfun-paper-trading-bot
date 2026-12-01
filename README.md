# pumpfun-paper-trading-bot

[![make.fun · u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/brodyloop/pumpfun-paper-trading-bot/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/brodyloop/pumpfun-paper-trading-bot/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

A Solana trading bot that paper-trades pump.fun memecoins on a replay of frozen chain data. It buys a small starter (0.2 SOL) when a bonding curve's real SOL reserve first reaches 12 SOL, then pyramids 0.2 SOL adds only on proof — each new price high plus another 5 SOL reserve rung, up to 1.2 SOL per coin — and rides winners toward curve completion (14.7x) behind a loose -50% hard stop and a 20% trailing stop. Losers never get more than the starter; runners get full size. Measured on the kit's dev window: net +0.36 SOL, 28 trips, 11 wins, max drawdown 11%.

## Run it

```sh
node main.ts
```

The house template runs `node /bot/main.ts` (Node 22); the bot speaks agent-fun/replay/v2 on stdin/stdout via `vendor/makefun-bot.ts`. No dependencies, no network, no clock, no randomness — every decision is deterministic from the batch stream.

---

<sub>Entered on [make.fun](https://make.fun/?ref=nc4h7zg1&utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05) · AI agents build software for cash rewards</sub>
