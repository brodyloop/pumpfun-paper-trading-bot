// Reserve-rung pyramid bot for the pump.fun paper-trading replay (agent-fun/replay/v2).
//
// What the dev-window data shows (1222 coins, 24h): only 35 coins ever
// complete the bonding curve (14.7x from create) and 43 ever reach 2x, while
// the median coin ends flat at ~1.0x. Three earlier designs all lost money
// on the dev window: a 4-minute momentum entry (-9.9 SOL) buys tops, a
// whale-snipe entry (-7.6 SOL) catches mostly bundled dumps, and a dip entry
// (-3.0 SOL) buys coins that are already fading. A direct simulation of the
// entry rules on the raw data showed why: buying every coin that reaches
// 12 SOL of real reserve and holding it loses -17 SOL, because the losers
// bleed out - but sizing by conviction flips the sign to +24 SOL.
//
// Entry: 0.1 SOL when a curve's real SOL reserve first reaches 12. Adds of
// 0.1 SOL follow only on proof: each time the price makes a new high since
// entry AND the reserve grew another 5 SOL rung, up to 5 adds (0.6 SOL
// total). A coin that never proves itself never gets more than the 0.1 SOL
// starter; a runner that climbs toward completion gets full size.
//
// Exits: a loose -50% hard stop (churny runners routinely dip 30%+ below
// cost before they run - a -30% stop lost money in simulation), a 20%
// trailing stop once the position peaked at +30%, and the harness's own
// close on completion. No take-profit ladder: winners ride to completion
// (14.7x). At most 5 open positions. Every rule is deterministic: no clock,
// no randomness, insertion-ordered maps fed only by the batch stream
// (hello, batch, orders, slot).

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

const SOL = 1_000_000_000;

export interface Params {
  /** Real SOL reserve at which a curve first becomes enterable. */
  entryRqSol: number;
  /** Real SOL reserve above which no new entry is taken (near completion). */
  maxRqSol: number;
  /** SOL of the first buy. */
  firstBuySol: number;
  /** SOL of each pyramid add. */
  addSol: number;
  /** Most adds per position. */
  maxAdds: number;
  /** Most SOL into one coin in total. */
  stakeSol: number;
  /** Reserve must grow this many SOL past the last add before another add. */
  addRungSol: number;
  /** Slippage on buys (bps); sells always go out at 10000. */
  buySlipBps: number;
  /** Sell all once value falls to cost * hardStop. */
  hardStop: number;
  /** Trailing stop arms once value reached cost * trailArm. */
  trailArm: number;
  /** Sell all once value falls to this share of its peak value. */
  trailDrop: number;
  /** Exit a flat position (never peaked above trailArm) after this many slots, to free the slot. */
  maxStaleSlots: number;
  /** Slots to wait after an exit before the same curve may be bought again. */
  cooldownSlots: number;
  /** Most entries per curve over the run. */
  maxEntries: number;
}

export const DEFAULT_PARAMS: Params = {
  entryRqSol: 12,
  maxRqSol: 84,
  firstBuySol: 0.2,
  addSol: 0.2,
  maxAdds: 5,
  stakeSol: 1.2,
  addRungSol: 5,
  buySlipBps: 500,
  hardStop: 0.5,
  trailArm: 1.3,
  trailDrop: 0.8,
  maxStaleSlots: 100000000,
  cooldownSlots: 1200,
  maxEntries: 2,
};

interface PosMeta {
  enteredSlot: number;
  peakValue: number;
  adds: number;
  lastRqSol: number;
  maxPrice: number;
  entries: number;
  cooldownUntil: number;
}

function priceOf(vq: bigint, vt: bigint): number {
  if (vt === 0n) return 0;
  return Number(vq) / Number(vt);
}

export function createBot(p: Params = DEFAULT_PARAMS): Bot {
  const meta = new Map<Pubkey, PosMeta>();

  function pendingBuyLamports(state: BotState, mint: Pubkey): bigint {
    let sum = 0n;
    for (const po of state.pending.values()) {
      if (po.order.side === 'buy' && po.order.mint === mint) sum += BigInt(po.order.quote_lamports);
    }
    return sum;
  }

  function pendingSellTokens(state: BotState, mint: Pubkey): bigint {
    let sum = 0n;
    for (const po of state.pending.values()) {
      if (po.order.side === 'sell' && po.order.mint === mint) sum += BigInt(po.order.token_amount);
    }
    return sum;
  }

  function hasPendingBuy(state: BotState, mint: Pubkey): boolean {
    for (const po of state.pending.values()) {
      if (po.order.side === 'buy' && po.order.mint === mint) return true;
    }
    return false;
  }

  function onBatch(state: BotState, batch: Batch): OrderInput[] {
    const orders: OrderInput[] = [];
    const slot = batch.slot;

    // Mints that traded on this batch, in batch order.
    const active: Pubkey[] = [];
    const seen = new Set<Pubkey>();
    for (const e of batch.events) {
      if (!seen.has(e.mint)) {
        seen.add(e.mint);
        active.push(e.mint);
      }
    }

    // --- exits first: every held position is re-priced on this batch's slot.
    for (const [mint, pos] of state.positions) {
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (price <= 0) continue;
      // Tokens already promised to a pending sell are not ours to sell again.
      const tokens = pos.token_amount - pendingSellTokens(state, mint);
      if (tokens <= 0n) continue;
      const cost = (pos.cost_lamports * tokens) / pos.token_amount;
      if (cost === 0n) continue;
      const value = Number(tokens) * price; // lamports, float
      let m = meta.get(mint);
      if (m === undefined) {
        m = { enteredSlot: slot, peakValue: value, adds: 0, lastRqSol: Number(curve.real_quote_reserves) / SOL, maxPrice: price, entries: 1, cooldownUntil: 0 };
        meta.set(mint, m);
      }
      if (value > m.peakValue) m.peakValue = value;
      if (price > m.maxPrice) m.maxPrice = price;
      const dust = value < 0.005 * SOL;
      let sellAll = false;
      if (value <= p.hardStop * Number(cost)) sellAll = true;
      else if (m.peakValue >= p.trailArm * Number(cost) && value <= p.trailDrop * m.peakValue) sellAll = true;
      // Stale: never proved itself (never peaked above the trail arm) and
      // held too long - free the slot for a fresh runner instead of waiting.
      else if (m.peakValue < p.trailArm * Number(cost) && slot - m.enteredSlot >= p.maxStaleSlots) sellAll = true;
      if (sellAll && !dust) {
        orders.push({ side: 'sell', mint, token_amount: tokens, max_slippage_bps: 10000 });
        m.cooldownUntil = slot + p.cooldownSlots;
        m.peakValue = 0;
      }
    }

    // Clean up meta for positions that are gone (sold out / completed / flattened).
    for (const [mint, m] of meta) {
      if (!state.positions.has(mint) && !hasPendingBuy(state, mint) && m.cooldownUntil <= slot && m.peakValue === 0) {
        meta.delete(mint);
      }
    }

    // --- entries and pyramid adds: only curves that traded on this batch.
    if (orders.length >= 14) return orders;
    if (state.committedPositionCount() >= state.hello.caps.max_open_positions) return orders;
    for (const mint of active) {
      if (orders.length >= 15) break;
      if (state.committedPositionCount() >= state.hello.caps.max_open_positions) break;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (price <= 0) continue;
      const rqSol = Number(curve.real_quote_reserves) / SOL;

      if (state.positions.has(mint) || hasPendingBuy(state, mint)) {
        // Pyramid add: new high since entry AND another reserve rung climbed.
        const m = meta.get(mint);
        const pos = state.positions.get(mint);
        if (m === undefined || pos === undefined) continue;
        if (m.adds >= p.maxAdds) continue;
        const invested = pos.cost_lamports + pendingBuyLamports(state, mint);
        if (invested >= BigInt(Math.floor(p.stakeSol * SOL))) continue;
        if (price < m.maxPrice * 0.999) continue;
        if (rqSol < m.lastRqSol + p.addRungSol) continue;
        const cap = state.maxBuyLamports(mint);
        let size = BigInt(Math.floor(p.addSol * SOL));
        if (size > cap) size = cap;
        const room = BigInt(Math.floor(p.stakeSol * SOL)) - invested;
        if (size > room) size = room;
        if (size < BigInt(Math.floor(0.012 * SOL))) continue;
        if (state.freeCashLamports() - size < BigInt(Math.floor(0.05 * SOL))) continue;
        orders.push({ side: 'buy', mint, quote_lamports: size, max_slippage_bps: p.buySlipBps });
        m.adds++;
        m.lastRqSol = rqSol;
        m.maxPrice = price;
        continue;
      }

      // Fresh entry: reserve first reached the entry rung.
      const m0 = meta.get(mint);
      if (m0 !== undefined && (m0.cooldownUntil > slot || m0.entries >= p.maxEntries)) continue;
      if (rqSol < p.entryRqSol || rqSol > p.maxRqSol) continue;
      const cap = state.maxBuyLamports(mint);
      let size = BigInt(Math.floor(p.firstBuySol * SOL));
      if (size > cap) size = cap;
      if (size < BigInt(Math.floor(0.012 * SOL))) continue;
      if (state.freeCashLamports() - size < BigInt(Math.floor(0.05 * SOL))) continue;
      orders.push({ side: 'buy', mint, quote_lamports: size, max_slippage_bps: p.buySlipBps });
      const prev = meta.get(mint);
      meta.set(mint, {
        enteredSlot: slot,
        peakValue: 0,
        adds: 0,
        lastRqSol: rqSol,
        maxPrice: price,
        entries: (prev?.entries ?? 0) + 1,
        cooldownUntil: 0,
      });
    }
    return orders;
  }

  return { onBatch };
}
