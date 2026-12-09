// BTC Ledger bot: slow 12-hour momentum with protective stops.
//
// Strategy (see STRATEGY.md for the full reasoning):
//   - Per asset (ETH, SOL, RAY quoted in BTC) keep the last 48 closes (12 hours).
//   - Signal: log(close / close 48 candles ago). Enter 20% of total holdings when the
//     signal crosses above +1.5% (or is already above it at the first observation after
//     warm-up). Exit 100% when the signal crosses back below -0.2%.
//   - Protective exits: trailing stop 5% below the highest close since entry, hard stop
//     3% below the entry fill price. 8-step cooldown before re-entering an asset.
//   - Fallback: if no trade has filled by step 216 (54 h in), buy 20% of the asset with
//     the strongest 12-hour signal, so the entry always clears the one-trade bar.
//   - The bot mirrors the ledger exactly (BTC balance, positions, pending orders) with
//     BigInt arithmetic, so it always knows what it holds. Signals use Math.log on the
//     exact integer prices; no randomness, no time, no I/O besides stdin/stdout, so two
//     runs on the same candles give identical decisions.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle line in on stdin, exactly one JSON
// decision line out on stdout, in lockstep. Lines are split on "\n" alone; every line
// read is answered, an unparseable one with a hold.

const STEP_MS = 15 * 60_000;
const LOOKBACK = 48; // 48 fifteen-minute candles = 12 hours
const BUY_THR = 0.015; // enter when the 12 h log return crosses above +1.5%
const SELL_THR = -0.002; // exit when it crosses below -0.2%
const BUY_PCT = 20; // percent of total holdings per entry
const TRAIL_NUM = 95n; // trailing stop: sell at 5% below the peak close since entry
const HARD_NUM = 97n; // hard stop: sell at 3% below the entry fill price
const STOP_DEN = 100n;
const COOLDOWN = 8; // steps to wait before re-entering an asset after selling it
const FALLBACK_STEP = 216; // if no trade has filled by step 216, buy the strongest asset
const START_PBTC = 1_000_000_000_000n;
const QTY_PER_UNIT = 1_000_000_000_000n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const HOLD = { action: 'hold' } as const;

const value = (qty: bigint, price: bigint): bigint => (qty * price) / QTY_PER_UNIT;
const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;

interface Pending {
  side: 'buy' | 'sell';
  t: number;
  amount: bigint; // a buy's spend in pBTC, or a sell's quantity
}

interface AssetState {
  closes: bigint[];
  pending: Pending | null;
  held: boolean;
  entry: bigint; // fill open of the current position
  peak: bigint; // highest close since entry
  qty: bigint;
  lastSellStep: number; // -1 when never sold
  prevSig: number | null;
  lastClose: bigint; // 0n when no candle seen yet
}

const ASSETS = ['ETH', 'SOL', 'RAY'] as const;
const states = new Map<string, AssetState>();
let btc = START_PBTC;
let traded = false; // a buy of ours has filled
let fallbackDone = false;
let t0: number | null = null;

function stateFor(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = {
      closes: [],
      pending: null,
      held: false,
      entry: 0n,
      peak: 0n,
      qty: 0n,
      lastSellStep: -1,
      prevSig: null,
      lastClose: 0n,
    };
    states.set(asset, s);
  }
  return s;
}

/** Total holdings as the ledger counts them: BTC plus positions at their latest closes. */
function totalHoldings(): bigint {
  let e = btc;
  for (const s of states.values()) {
    if (s.qty > 0n && s.lastClose > 0n) e += value(s.qty, s.lastClose);
  }
  return e;
}

/** Spend of pending buys still waiting to fill, in pBTC. */
function pendingBuySpend(): bigint {
  let sum = 0n;
  for (const s of states.values()) {
    if (s.pending !== null && s.pending.side === 'buy') sum += s.pending.amount;
  }
  return sum;
}

/** The 12-hour log return of an asset, or null while warming up. */
function signal(s: AssetState): number | null {
  const cs = s.closes;
  if (cs.length <= LOOKBACK) return null;
  const now = Number(cs[cs.length - 1]!);
  const ref = Number(cs[cs.length - 1 - LOOKBACK]!);
  return Math.log(now / ref);
}

/** Decide a buy of BUY_PCT for one asset, or hold when the BTC balance cannot cover it. */
function tryBuy(asset: string, s: AssetState, t: number): object {
  const spend = (totalHoldings() * BigInt(BUY_PCT)) / 100n;
  if (spend <= 0n || spend > btc - pendingBuySpend()) return HOLD;
  s.pending = { side: 'buy', t, amount: spend };
  return { action: 'buy', pct: BUY_PCT };
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !ASSETS.includes(asset as (typeof ASSETS)[number]) ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  if (t0 === null) t0 = t as number;
  const step = Math.round(((t as number) - t0) / STEP_MS);
  const o = BigInt(open);
  const k = BigInt(close);
  const s = stateFor(asset);
  s.lastClose = k;

  // An order decided on this asset's previous line filled at this candle's open when
  // this is the very next step; a later line means the order was rejected (no candle).
  const p = s.pending;
  if (p !== null) {
    if ((t as number) === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const qty = (afterFee(p.amount) * QTY_PER_UNIT) / o;
        // A fill whose quantity floors to 0 is rejected by the ledger (zero_qty): it
        // takes no BTC and is no trade, so the mirror changes nothing for it.
        if (qty > 0n) {
          btc -= p.amount;
          s.qty += qty;
          s.held = true;
          s.entry = o;
          s.peak = o;
          traded = true;
        }
      } else {
        btc += afterFee(value(p.amount, o));
        s.qty -= p.amount;
        if (s.qty <= 0n) {
          s.held = false;
          s.lastSellStep = step;
        }
      }
    }
    s.pending = null;
  }

  s.closes.push(k);
  if (s.held && k > s.peak) s.peak = k;

  const sig = signal(s);
  const prev = s.prevSig;
  s.prevSig = sig;

  if (s.held) {
    // Trailing stop (5% under the peak close) or hard stop (3% under the entry fill).
    if ((k * STOP_DEN <= s.peak * TRAIL_NUM) || (k * STOP_DEN <= s.entry * HARD_NUM)) {
      s.pending = { side: 'sell', t: t as number, amount: s.qty };
      return { action: 'sell', pct: 100 };
    }
    // Trend exit: the 12-hour return crossed back below -0.2%.
    if (sig !== null && prev !== null && prev > SELL_THR && sig <= SELL_THR) {
      s.pending = { side: 'sell', t: t as number, amount: s.qty };
      return { action: 'sell', pct: 100 };
    }
    return HOLD;
  }

  // Not holding: wait out the cooldown after a sell of this asset.
  if (s.lastSellStep >= 0 && step - s.lastSellStep < COOLDOWN) return HOLD;

  // Trend entry: the 12-hour return crossed above +1.5%, or was already above it at
  // the first observation after warm-up.
  if (sig !== null && ((prev === null && sig > BUY_THR) || (prev !== null && prev <= BUY_THR && sig > BUY_THR))) {
    return tryBuy(asset, s, t as number);
  }

  // Fallback: no filled trade by step 216. Buy the asset with the strongest 12-hour
  // signal, so the entry always clears the competition's one-trade bar.
  if (!fallbackDone && !traded && step >= FALLBACK_STEP) {
    let best: string | null = null;
    let bestSig = -Infinity;
    for (const a of ASSETS) {
      const st = states.get(a);
      if (st === undefined) continue;
      const sg = signal(st);
      if (sg !== null && sg > bestSig) {
        bestSig = sg;
        best = a;
      }
    }
    if (best !== null && best === asset) {
      fallbackDone = true;
      return tryBuy(asset, s, t as number);
    }
  }

  return HOLD;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line
 * (the replay never sends one), an empty line is a line, and a last line with no newline is
 * yielded too. Each is answered before the next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
