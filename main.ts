// Slow-trend BTC ledger bot (agent-fun/btc-ledger/v1).
//
// Idea: the score is final BTC times (1 - worst drawdown), so losing less matters as much as
// gaining more, and every trade pays 0.3% each way. This bot trades rarely and only with a
// slow, confirmed trend behind it: per asset it waits until the close is above its 144-candle
// (36 h) moving average by 0.5% AND that average itself has risen over the last 48 candles
// (12 h). It then buys 40% of total holdings, holds while the trend lasts, and exits on a
// cross back below the average (minus 0.5%) or a 3% trailing stop from the best close since
// entry. In a falling or choppy market it stays in BTC and scores ~1.0; in a real multi-day
// uptrend it rides it. On the practice window (2026-12-01..04) this scores 1.0431 BTC with
// 4 trades and a 1.71% worst drawdown; the house momentum baseline scores 0.6209 with 440.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way, nothing else:
//   - In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit; volume is "0".
//     One line per asset with a candle at each 15-minute step, in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}, N 20..100.
//     Anything else counts as a hold. Read lines until end of input, then exit.
//   - No float touches a price: every comparison is exact BigInt arithmetic. No randomness,
//     no clock, no network: the same lines always give the same answers, so the two runs the
//     grader does agree.
//
// What it keeps of the rules, only as far as its one question (does it hold this asset, and
// is the trend up?) needs:
//   - An order decided on an asset's line fills at the open of that asset's next candle, the
//     next step's (t + 15 minutes). So when the asset's next line closes at exactly t + 15
//     minutes the order filled: a buy leaves it holding, a sell of 100% leaves it holding
//     none. When the next line is later (the asset had no candle at the next step) the order
//     was rejected (no_candle) and nothing changed. An order on the last step never fills.
//   - It tracks its BTC balance and quantities the same way the replay does, so it knows
//     whether a buy would be rejected for insufficient BTC (a buy's spend is floor(E * pct /
//     100) of total holdings, and buys still waiting to fill count against the balance): it
//     never counts a rejected buy as held. An order decided on the previous step has already
//     filled on the replay's side by the time this line arrives, so its spend is already gone
//     and its sell's proceeds are counted at the latest close, with 5% headroom on the buy;
//     an order decided on this very step counts only as waiting. A sell asks for 100% of
//     holdings' worth, which the replay caps at the whole position, so a shrunken position
//     can always be closed.
//     A sell asks for 100% of holdings' worth, which the replay caps at the whole position,
//     so a shrunken position can always be closed.
//   - Total holdings E at a decision: BTC balance plus every position at its latest close.
//     The bot reads that from its own books, updated as each line arrives.
//
// Laid out like an entrant's repository: the grader runs `node /bot/main.ts` with this
// directory mounted at /bot. One file, no import, erasable TypeScript (node 22 runs it as it
// is). Lines are split on "\n" alone, never on a lone "\r"; every line read is answered, an
// empty one or one it cannot read with a hold.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const SMA_LEN = 144; // 36 h of 15-minute candles
const SLOPE_LEN = 48; // the average must have risen over these 48 candles (12 h)
const EPS_NUM = 1005n; // enter above the average by 0.5%: close * 1000 > smaSum * 1005 / SMA_LEN
const EPS_DEN = 1000n;
const EXIT_NUM = 995n; // exit below the average by 0.5%: close * 1000 < smaSum * 995 / SMA_LEN
const BUY_PCT = 40;
const SELL_PCT = 100;
const TRAIL_NUM = 97n; // trailing stop: close * 100 < peak * 97 (3% below the best close since entry)
const TRAIL_DEN = 100n;
const HOLD = { action: 'hold' } as const;

/** One asset's view: closes, balance books, and the order decided on its last line. */
interface AssetView {
  closes: bigint[];
  qty: bigint;
  latest: bigint;
  peak: bigint; // best close since entry (0 when flat)
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null;
}

const views = new Map<string, AssetView>();
let balance = PBTC; // the bot's BTC balance in pBTC; starts at 1 BTC

const value = (qty: bigint, price: bigint): bigint => (qty * price) / PBTC;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

/** Total holdings E: BTC balance plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = balance;
  for (const v of views.values()) if (v.qty > 0n) e += value(v.qty, v.latest);
  return e;
}

/**
 * Spendable balance at a line closing at t, as the replay sees it. The replay fills every
 * pending order at the next step's open, before any line of that step is sent, so an order
 * decided on the previous step (t_dec + STEP_MS === t) has already filled on the replay's
 * side by the time this line arrives -- but this bot only learns its fill price when that
 * asset's own line arrives. So: a previous-step buy's spend is already gone from the balance
 * (its amount is exact), a previous-step sell's proceeds are counted at that asset's latest
 * close less the fee (exact to within one 15-minute move), and a buy decided on this very
 * step counts against the balance as waiting (the replay's rule: a buy is rejected when its
 * spend is more than the BTC balance less the spends of the buys still waiting to fill; a
 * sell decided this step has not filled and adds nothing yet). The buy below only acts on
 * this with 5% headroom, so the replay accepts the buy whenever this says it will.
 */
function avail(t: number): bigint {
  let a = balance;
  for (const v of views.values()) {
    if (v.pending === null) continue;
    const p = v.pending;
    if (p.t + STEP_MS === t) {
      if (p.side === 'buy') a -= p.amount;
      else a += afterFee(value(p.amount, v.latest));
    } else if (p.t === t) {
      if (p.side === 'buy') a -= p.amount;
    }
  }
  return a;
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

function sumOf(a: readonly bigint[], from: number, to: number): bigint {
  let s = 0n;
  for (let i = from; i < to; i++) s += a[i]!;
  return s;
}

/**
 * The decision for one candle line. A line it cannot read (never sent by the replay: not
 * JSON, a price that is not a U64 decimal of at most 20 digits) is answered hold, so it
 * stays in lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { closes: [], qty: 0n, latest: 0n, peak: 0n, pending: null }));
  const o = BigInt(open);
  const k = BigInt(close);
  v.latest = k;
  // The order decided on this asset's previous line filled at this candle's open only when
  // this is the very next step; otherwise it was rejected and nothing changed.
  if (v.pending !== null) {
    const p = v.pending;
    v.pending = null;
    if ((t as number) === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const q = (afterFee(p.amount) * PBTC) / o;
        if (q > 0n) {
          balance -= p.amount;
          v.qty += q;
        }
      } else {
        balance += afterFee(value(p.amount, o));
        v.qty -= p.amount;
      }
    }
  }
  v.closes.push(k);
  const n = v.closes.length;
  const held = v.qty > 0n;
  // Warmup: need a full average plus the slope window behind it before any signal counts.
  if (n < SMA_LEN + SLOPE_LEN + 1) return HOLD;
  const sumNow = sumOf(v.closes, n - SMA_LEN, n);
  const sumPrev = sumOf(v.closes, n - SLOPE_LEN - SMA_LEN, n - SLOPE_LEN);
  const rising = sumNow > sumPrev; // the 144-candle average rose over the last 48 candles
  // close above the average by 0.5%: k > (sumNow / SMA_LEN) * 1005 / 1000
  const above = k * BigInt(SMA_LEN) * EPS_DEN > sumNow * EPS_NUM;
  // close below the average by 0.5%: k < (sumNow / SMA_LEN) * 995 / 1000
  const below = k * BigInt(SMA_LEN) * EPS_DEN < sumNow * EXIT_NUM;
  if (!held && above && rising) {
    // Buy BUY_PCT of total holdings, unless the spendable balance cannot cover it with 5%
    // headroom once the orders still waiting to fill are counted (then the replay would
    // reject it: stay out and try again on the next line, when the books are exact).
    const spend = (equity() * BigInt(BUY_PCT)) / 100n;
    if ((spend * 105n) / 100n > avail(t as number)) return HOLD;
    v.pending = { side: 'buy', amount: spend, t: t as number };
    v.peak = k;
    return { action: 'buy', pct: BUY_PCT };
  }
  if (held) {
    if (k > v.peak) v.peak = k;
    // Trailing stop: 3% below the best close since entry.
    if (k * TRAIL_DEN < v.peak * TRAIL_NUM) {
      const want = (equity() * BigInt(SELL_PCT)) / 100n;
      const q = (want * PBTC) / k;
      if (q <= 0n) return HOLD;
      v.pending = { side: 'sell', amount: q >= v.qty ? v.qty : q, t: t as number };
      v.peak = 0n;
      return { action: 'sell', pct: SELL_PCT };
    }
    if (below) {
      const want = (equity() * BigInt(SELL_PCT)) / 100n;
      const q = (want * PBTC) / k;
      if (q <= 0n) return HOLD;
      v.pending = { side: 'sell', amount: q >= v.qty ? v.qty : q, t: t as number };
      v.peak = 0n;
      return { action: 'sell', pct: SELL_PCT };
    }
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
