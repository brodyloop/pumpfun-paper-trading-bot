// Entrypoint for the pump.fun paper-trading bot (agent-fun/replay/v2).
// The house template runs `node /bot/main.ts`; the shim owns the wire
// (hello, batch, orders, slot) and this file only hands it the strategy.

import { runBot } from './vendor/makefun-bot.ts';
import { createBot } from './strategy.ts';

await runBot(createBot());
