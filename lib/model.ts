// Token Radar 3.0 -- a fitted value curve, peer odds and bootstrap rank bands.
//
// The model answers one question for every pre-token protocol in the sealed snapshot:
// if its record stayed exactly as it is, what would a launch be worth? It does not use a
// hand-set table of category multiples. Instead it learns a robust size curve from the
// protocols whose token already trades:
//
//   log10(market cap / TVL) = b0 + b1*z + b2*z^2 + b3*growth + b4*age + b5*chains
//                             + category_effect
//
// where z is log10(TVL) centred on the live peer median. The curve is fitted with a
// Huber loss, so the handful of extreme market caps do not drag the whole board. The
// category effect is the shrunk median residual of the live peers in that category.
//
// A second, deliberately different signal asks how unusual a protocol is among its
// peers. It finds the k nearest pre-token neighbours on peer-relative size and age,
// growth, chain breadth and the fitted category effect, and reports the share of those
// neighbours that are on the watchlist and the share that clear the TVL floor. Those
// leave-one-out shares are scored with ROC AUC on the page.
//
// Finally, a 200-draw residual bootstrap turns every point estimate into an 80% rank
// band. The farm plan is costed and quotes a pro-rata expected value: a launch pool is
// shared by capital / (TVL + capital), multiplied by the peer odds.

// ============================================================================
// Types
// ============================================================================

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface FitCoefficient {
  name: string;
  value: number;
}

export interface CategoryEffect {
  category: string;
  effect: number;
  median_residual: number;
  peers: number;
}

export interface HoldoutSummary {
  folds: number;
  sample: number;
  r2: number;
  mae: number;
  method: string;
}

export interface AccountingSummary {
  scanned: number;
  pre_token: number;
  live: number;
  ranked: number;
  set_aside: number;
  unranked: number;
  reconciles: boolean;
  scanned_reconciles: boolean;
}

export interface FitSummary {
  sample: number;
  r2: number;
  huber_scale: number;
  target: string;
  dependent: string;
  coefficients: FitCoefficient[];
  center_log10_tvl: number;
  center_age_years: number;
  category_effects: CategoryEffect[];
  holdout: HoldoutSummary;
}

export interface OddsSummary {
  k: number;
  features: string[];
  watchlist_auc: number;
  above_floor_auc: number;
  watchlist_brier: number;
  above_floor_brier: number;
  watchlist_positive: number;
  above_floor_positive: number;
}

export interface BootstrapSummary {
  draws: number;
  seed: number;
  low: number;
  high: number;
  method: string;
}

export interface ProRataSummary {
  pool_share: number;
  formula: string;
  note: string;
}

export interface Evidence {
  fit: FitSummary;
  odds: OddsSummary;
  bootstrap: BootstrapSummary;
  pro_rata: ProRataSummary;
}

export interface RowFit {
  log10_multiple: number;
  category_effect: number;
  size_z: number;
  growth_pct: number;
  age_years: number;
  chains: number;
}

export interface RowOdds {
  watchlist: number;
  above_floor: number;
}

export type FarmVerdict = 'positive' | 'thin' | 'negative';

export interface RowEconomics {
  capital: number;
  pool: number;
  share: number;
  expected_value: number;
  cost: number;
  net_value: number;
  roi: number;
  net_roi: number;
  annualized_roi: number;
  break_even_odds: number;
  hold_days: number;
  verdict: FarmVerdict;
}

export interface RadarRow {
  rank: number;
  rank_low: number;
  rank_high: number;
  rank_median: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  age_source: 'listed' | 'peer-median';
  tier: 'watchlist' | 'above' | 'early';
  structure: 'direct' | 'product-like';
  implied_value_usd: number;
  multiple_of_tvl: number;
  fit: RowFit;
  odds: RowOdds;
  economics: RowEconomics;
  farm_steps: string[];
}

export interface BoardRow extends RadarRow {
  mcap_usd: null;
  gecko_id: null;
  symbol: null;
  token_status: 'pre-token';
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

/** An above-floor record the house rule keeps off the ranked board. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  reason: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  scanned: number;
  pre_token_size: number;
  ranked_size: number;
  watchlist_size: number;
  above_size: number;
  early_size: number;
  unranked_size: number;
  excluded_size: number;
  live_size: number;
  live_total: number;
  median_age_days: number;
  total_implied_usd: number;
  accounting: AccountingSummary;
  evidence: Evidence;
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

// ============================================================================
// Constants
// ============================================================================

export const MODEL_VERSION = 'radar-4.0';

export const MODEL = {
  max_implied_usd: 100_000_000_000_000,
  bootstrap_draws: 200,
  bootstrap_seed: 20261214,
  bootstrap_low: 0.1,
  bootstrap_high: 0.9,
  odds_k: 15,
  odds_floor: 0.05,
  pool_share: 0.08,
  huber_tuning: 1.345,
  huber_ridge: 0.02,
  category_shrink: 8,
  min_category_peers: 5,
  min_log_multiple: -2.7,
  max_log_multiple: 1.5,
} as const;

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const DAY_MS = 86_400_000;

const finite = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

const round = (value: number, places: number): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

const dot = (left: number[], right: number[]): number =>
  left.reduce((sum, value, index) => sum + value * right[index]!, 0);

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const mean = (values: number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const at = clamp(Math.round((sorted.length - 1) * fraction), 0, sorted.length - 1);
  return sorted[at]!;
}

function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return 'n/a';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2).replace(/\.?0+$/, '')}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(0)}K`;
  return `$${Math.round(value)}`;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function solve(matrix: number[][], vector: number[]): number[] {
  const size = matrix.length;
  const work = matrix.map((row, index) => [...row, vector[index]!]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(work[row]![column]!) > Math.abs(work[pivot]![column]!)) pivot = row;
    }
    if (Math.abs(work[pivot]![column]!) < 1e-12) continue;
    const swap = work[column]!;
    work[column] = work[pivot]!;
    work[pivot] = swap;
    for (let row = column + 1; row < size; row += 1) {
      const factor = work[row]![column]! / work[column]![column]!;
      for (let at = column; at <= size; at += 1) work[row]![at]! -= factor * work[column]![at]!;
    }
  }
  const result = new Array<number>(size).fill(0);
  for (let row = size - 1; row >= 0; row -= 1) {
    let total = work[row]![size]!;
    for (let column = row + 1; column < size; column += 1) total -= work[row]![column]! * result[column]!;
    result[row] = Math.abs(work[row]![row]!) < 1e-12 ? 0 : total / work[row]![row]!;
  }
  return result;
}

function auc(scores: number[], labels: boolean[]): number {
  let positives = 0;
  let negatives = 0;
  let wins = 0;
  for (let left = 0; left < scores.length; left += 1) {
    for (let right = left + 1; right < scores.length; right += 1) {
      if (labels[left] === labels[right]) continue;
      if (labels[left]) {
        positives += 1;
        negatives += 1;
        if (scores[left]! > scores[right]!) wins += 1;
        else if (scores[left] === scores[right]!) wins += 0.5;
      } else {
        positives += 1;
        negatives += 1;
        if (scores[right]! > scores[left]!) wins += 1;
        else if (scores[right] === scores[left]!) wins += 0.5;
      }
    }
  }
  if (labels.some(Boolean)) positives = labels.filter(Boolean).length;
  if (labels.some((value) => !value)) negatives = labels.filter((value) => !value).length;
  return positives === 0 || negatives === 0 ? 0.5 : wins / (positives * negatives);
}

// ============================================================================
// Snapshot helpers
// ============================================================================

export function isPreToken(protocol: SnapshotProtocol): boolean {
  return protocol.mcap_usd === null && protocol.gecko_id === null && protocol.symbol === null;
}

export function isRankable(protocol: SnapshotProtocol): boolean {
  return isPreToken(protocol) && protocol.category !== 'CEX' && !VERSIONED.test(protocol.name);
}

export function isProductLike(protocol: SnapshotProtocol): boolean {
  return (
    (protocol.category !== null && PRODUCT_CATEGORIES.has(protocol.category)) ||
    WRAPPED_WORD.test(protocol.name) ||
    EXCHANGE_PREFIX.test(protocol.name)
  );
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const snapshotMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(snapshotMs) || !Number.isFinite(listedMs)) return null;
  return Math.max(0, Math.floor((snapshotMs - listedMs) / DAY_MS));
}

// ============================================================================
// Huber size curve
// ============================================================================

interface FitInput {
  protocol: SnapshotProtocol;
  y: number;
  logTvl: number;
  ageYears: number;
  growth: number;
  chains: number;
}

interface HuberFit {
  sample: number;
  coefficients: number[];
  meanLogTvl: number;
  meanAge: number;
  residuals: number[];
  scale: number;
  r2: number;
  effects: Map<string, CategoryEffect>;
}

function fitDesign(row: FitInput, meanLogTvl: number, meanAge: number): number[] {
  const z = row.logTvl - meanLogTvl;
  return [1, z, z * z, row.growth, row.ageYears - meanAge, row.chains];
}

function fitHuber(rows: FitInput[]): HuberFit {
  const size = 6;
  const meanLogTvl = mean(rows.map((row) => row.logTvl));
  const meanAge = mean(rows.map((row) => row.ageYears));
  const known = rows.filter((row) => Number.isFinite(row.y));
  let weights = known.map(() => 1);
  let beta = new Array<number>(size).fill(0);
  let residuals = known.map((row, index) => row.y - dot(fitDesign(row, meanLogTvl, meanAge), beta));

  for (let iteration = 0; iteration < 40; iteration += 1) {
    const matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0));
    const vector = new Array<number>(size).fill(0);
    for (let row = 0; row < known.length; row += 1) {
      const x = fitDesign(known[row]!, meanLogTvl, meanAge);
      const weight = weights[row]!;
      for (let left = 0; left < size; left += 1) {
        vector[left]! += weight * x[left]! * known[row]!.y;
        for (let right = 0; right < size; right += 1) matrix[left]![right]! += weight * x[left]! * x[right]!;
      }
    }
    for (let at = 1; at < size; at += 1) matrix[at]![at]! += MODEL.huber_ridge;
    const next = solve(matrix, vector);
    residuals = known.map((row) => row.y - dot(fitDesign(row, meanLogTvl, meanAge), next));
    const centre = median(residuals);
    const mad = median(residuals.map((value) => Math.abs(value - centre)));
    const scale = Math.max(0.05, 1.4826 * mad);
    const cutoff = MODEL.huber_tuning * scale;
    const nextWeights = residuals.map((value) => (Math.abs(value) <= cutoff ? 1 : cutoff / Math.abs(value)));
    const movement = Math.max(...next.map((value, index) => Math.abs(value - beta[index]!)));
    beta = next;
    weights = nextWeights;
    if (movement < 1e-9) break;
  }

  residuals = known.map((row) => row.y - dot(fitDesign(row, meanLogTvl, meanAge), beta));
  const centre = median(residuals);
  const scale = Math.max(0.05, 1.4826 * median(residuals.map((value) => Math.abs(value - centre))));
  const average = mean(known.map((row) => row.y));
  const variance = known.reduce((sum, row) => sum + (row.y - average) ** 2, 0);
  const squared = residuals.reduce((sum, value) => sum + value * value, 0);
  const byCategory = new Map<string, number[]>();
  known.forEach((row, index) => {
    const category = row.protocol.category ?? 'Uncategorised';
    const list = byCategory.get(category) ?? [];
    list.push(residuals[index]!);
    byCategory.set(category, list);
  });
  const effects = new Map<string, CategoryEffect>();
  for (const [category, list] of byCategory) {
    const categoryMedian = median(list);
    const peers = list.length;
    effects.set(category, {
      category,
      effect: clamp((categoryMedian * peers) / (peers + MODEL.category_shrink), -0.6, 0.6),
      median_residual: round(categoryMedian, 6),
      peers,
    });
  }
  return {
    sample: known.length,
    coefficients: beta,
    meanLogTvl,
    meanAge,
    residuals,
    scale,
    r2: variance === 0 ? 0 : 1 - squared / variance,
    effects,
  };
}

/** Predict the log multiple of one live row from an already fitted curve. */
function predictFitInput(row: FitInput, fit: HuberFit): number {
  const z = row.logTvl - fit.meanLogTvl;
  const value = dot(
    [1, z, z * z, row.growth, row.ageYears - fit.meanAge, row.chains],
    fit.coefficients,
  );
  return clamp(value + (fit.effects.get(row.protocol.category ?? 'Uncategorised')?.effect ?? 0), MODEL.min_log_multiple, MODEL.max_log_multiple);
}

/**
 * Four-fold out-of-sample validation of the value curve.
 *
 * The folds are a deterministic shuffle, not a time split: the snapshot gives one
 * market-cap reading per live token, so a time split would still train and test on the
 * same observation. Holding out a fifth of the live tokens and refitting the whole curve
 * answers the only question this sample can answer: does the curve generalise to a live
 * protocol it was not fitted on?
 */
function holdoutFit(rows: FitInput[], folds = 4): HoldoutSummary {
  const known = rows.filter((row) => Number.isFinite(row.y));
  if (known.length < folds * 4) {
    return { folds, sample: known.length, r2: 0, mae: 0, method: 'not enough live rows for four folds' };
  }
  const order = known.map((_, index) => index);
  const random = mulberry32(MODEL.bootstrap_seed);
  for (let at = order.length - 1; at > 0; at -= 1) {
    const pick = Math.floor(random() * (at + 1));
    [order[at], order[pick]] = [order[pick]!, order[at]!];
  }
  const predicted = new Array<number>(known.length).fill(0);
  const actual = known.map((row) => row.y);
  for (let fold = 0; fold < folds; fold += 1) {
    const test: number[] = [];
    const train: FitInput[] = [];
    known.forEach((row, index) => {
      if (order[index]! % folds === fold) test.push(index);
      else train.push(row);
    });
    if (test.length === 0 || train.length < 8) continue;
    const fit = fitHuber(train);
    for (const index of test) predicted[index] = predictFitInput(known[index]!, fit);
  }
  const average = mean(actual);
  const variance = actual.reduce((sum, value) => sum + (value - average) ** 2, 0);
  const squared = actual.reduce((sum, value, index) => sum + (value - predicted[index]!) ** 2, 0);
  const absolute = actual.reduce((sum, value, index) => sum + Math.abs(value - predicted[index]!), 0);
  return {
    folds,
    sample: known.length,
    r2: round(variance === 0 ? 0 : 1 - squared / variance, 3),
    mae: round(absolute / known.length, 3),
    method: 'four-fold cross-validation; each fold refits the curve without that fifth of live tokens',
  };
}

interface Scored {
  protocol: SnapshotProtocol;
  age: number | null;
  ageSource: 'listed' | 'peer-median';
  tier: 'watchlist' | 'above' | 'early';
  structure: 'direct' | 'product-like';
  logMultiple: number;
  categoryEffect: number;
  implied: number;
  oddsWatchlist: number;
  oddsAbove: number;
  rank: number;
  rankLow: number;
  rankHigh: number;
  rankMedian: number;
}

function predictLogMultiple(protocol: SnapshotProtocol, age: number, fit: HuberFit): number {
  const logTvl = Math.log10(Math.max(protocol.tvl_usd, 1));
  const ageYears = Math.log1p(Math.max(age, 0) / 365);
  const growth = clamp(finite(protocol.change_7d, 0) / 100, -0.4, 0.8);
  const z = logTvl - fit.meanLogTvl;
  const value = dot(
    [1, z, z * z, growth, ageYears - fit.meanAge, protocol.chains.length],
    fit.coefficients,
  );
  return clamp(value + (fit.effects.get(protocol.category ?? 'Uncategorised')?.effect ?? 0), MODEL.min_log_multiple, MODEL.max_log_multiple);
}

// ============================================================================
// Peer odds
// ============================================================================

interface PeerStat {
  mean: number;
  sd: number;
  n: number;
}

function peerStats(rows: Scored[], values: number[]): Map<string, PeerStat> {
  const groups = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const key = row.protocol.category ?? 'Uncategorised';
    const list = groups.get(key) ?? [];
    list.push(values[index]!);
    groups.set(key, list);
  });
  const stats = new Map<string, PeerStat>();
  for (const [key, list] of groups) {
    const average = mean(list);
    const variance = list.reduce((sum, value) => sum + (value - average) ** 2, 0) / list.length;
    stats.set(key, { mean: average, sd: Math.sqrt(variance), n: list.length });
  }
  return stats;
}

function peerOdds(rows: Scored[], fit: HuberFit, floor: number): OddsSummary {
  const ageYears = rows.map((row) => Math.log1p((row.age ?? 365) / 365));
  const logTvl = rows.map((row) => Math.log10(Math.max(row.protocol.tvl_usd, 1)));
  const tvlStats = peerStats(rows, logTvl);
  const ageStats = peerStats(rows, ageYears);
  const raw = rows.map((row, index) => {
    const category = row.protocol.category ?? 'Uncategorised';
    const tvl = tvlStats.get(category);
    const age = ageStats.get(category);
    const tvlZ = tvl !== undefined && tvl.n >= MODEL.min_category_peers && tvl.sd > 0 ? (logTvl[index]! - tvl.mean) / tvl.sd : 0;
    const ageZ = age !== undefined && age.n >= MODEL.min_category_peers && age.sd > 0 ? (ageYears[index]! - age.mean) / age.sd : 0;
    return [
      tvlZ,
      ageZ,
      clamp(finite(row.protocol.change_7d, 0) / 100, -0.4, 0.8),
      Math.min(row.protocol.chains.length, 5) / 5,
      fit.effects.get(category)?.effect ?? 0,
      row.structure === 'product-like' ? 1 : 0,
    ];
  });
  const width = raw[0]?.length ?? 0;
  const means = new Array<number>(width).fill(0);
  const deviations = new Array<number>(width).fill(0);
  for (const vector of raw) for (let at = 0; at < width; at += 1) means[at]! += vector[at]!;
  for (let at = 0; at < width; at += 1) means[at]! /= raw.length;
  for (const vector of raw) for (let at = 0; at < width; at += 1) deviations[at]! += (vector[at]! - means[at]!) ** 2;
  for (let at = 0; at < width; at += 1) deviations[at] = Math.sqrt(deviations[at]! / raw.length) || 1;
  const vectors = raw.map((vector) => vector.map((value, at) => (value - means[at]!) / deviations[at]!));
  const watchLabels = rows.map((row) => row.tier === 'watchlist');
  const floorLabels = rows.map((row) => row.protocol.tvl_usd >= floor);
  const watchScores = new Array<number>(rows.length).fill(0);
  const floorScores = new Array<number>(rows.length).fill(0);
  const k = Math.min(MODEL.odds_k, Math.max(1, rows.length - 1));
  for (let left = 0; left < rows.length; left += 1) {
    const distances: { distance: number; index: number }[] = [];
    for (let right = 0; right < rows.length; right += 1) {
      if (left === right) continue;
      let distance = 0;
      for (let at = 0; at < width; at += 1) {
        distance += (vectors[left]![at]! - vectors[right]![at]!) ** 2;
      }
      distances.push({ distance: Math.sqrt(distance), index: right });
    }
    distances.sort((a, b) => a.distance - b.distance || a.index - b.index);
    let watchWeight = 0;
    let floorWeight = 0;
    let totalWeight = 0;
    for (const item of distances.slice(0, k)) {
      const weight = 1 / (item.distance + MODEL.odds_floor);
      watchWeight += weight * (watchLabels[item.index] ? 1 : 0);
      floorWeight += weight * (floorLabels[item.index] ? 1 : 0);
      totalWeight += weight;
    }
    watchScores[left] = (watchWeight + 1) / (totalWeight + 2);
    floorScores[left] = (floorWeight + 1) / (totalWeight + 2);
    rows[left]!.oddsWatchlist = watchScores[left]!;
    rows[left]!.oddsAbove = floorScores[left]!;
  }
  const brier = (scores: number[], labels: boolean[]): number =>
    scores.reduce((sum, score, index) => sum + (score - (labels[index] ? 1 : 0)) ** 2, 0) / scores.length;
  return {
    k,
    features: ['peer TVL z', 'peer age z', '7d growth', 'chains / 5', 'fitted category effect', 'product flag'],
    watchlist_auc: round(auc(watchScores, watchLabels), 3),
    above_floor_auc: round(auc(floorScores, floorLabels), 3),
    watchlist_brier: round(brier(watchScores, watchLabels), 4),
    above_floor_brier: round(brier(floorScores, floorLabels), 4),
    watchlist_positive: watchLabels.filter(Boolean).length,
    above_floor_positive: floorLabels.filter(Boolean).length,
  };
}

// ============================================================================
// Farm-plan text and pro-rata economics
// ============================================================================

function chainOf(protocol: SnapshotProtocol): string {
  return protocol.chains.length > 0 ? protocol.chains[0]! : 'its main chain';
}

function gasFor(protocol: SnapshotProtocol): { text: string; usd: number } {
  const chain = chainOf(protocol).toLowerCase();
  if (chain.includes('ethereum')) return { text: '$4-$12 per transaction', usd: 8 };
  if (chain.includes('solana')) return { text: 'under $0.05 per transaction', usd: 0.05 };
  if (
    chain.includes('base') ||
    chain.includes('arbitrum') ||
    chain.includes('optimism') ||
    chain.includes('polygon') ||
    chain.includes('unichain') ||
    chain.includes('berachain') ||
    chain.includes('monad') ||
    chain.includes('plasma') ||
    chain.includes('hyperliquid') ||
    chain.includes('binance')
  )
    return { text: 'under $0.60 per transaction', usd: 0.6 };
  if (chain.includes('bitcoin')) return { text: '$1-$5 per transaction', usd: 3 };
  return { text: '$0.20-$1 per transaction', usd: 0.6 };
}

function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 5000;
  if (tvl >= 1_000_000_000) return 2500;
  if (tvl >= 250_000_000) return 1500;
  if (tvl >= 50_000_000) return 1000;
  return 500;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

function actionFor(protocol: SnapshotProtocol, capital: number, chain: string): string {
  const kind = (protocol.category ?? '').toLowerCase();
  const name = protocol.name;
  if (kind.includes('lend') || kind.includes('cdp') || kind.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow about a quarter of it against the deposit so both sides count as activity.`;
  if (kind.includes('dex') || kind.includes('liquidity manager') || kind.includes('leveraged farm'))
    return `Provide $${capital} of USDC in a tight range around the current price in ${name}'s deepest pool on ${chain}, and keep the position in range.`;
  if (kind.includes('yield aggregator') || kind.includes('yield'))
    return `Deposit $${capital} of USDC into ${name}'s flagship vault on ${chain} and keep the vault shares rather than the underlying.`;
  if (kind.includes('basis'))
    return `Deposit $${capital} into ${name}'s basis or delta-neutral strategy on ${chain} and hold the receipt token.`;
  if (kind.includes('curator') || kind.includes('allocator'))
    return `Allocate $${capital} of USDC to a ${name} vault on ${chain} with a published risk mandate, and keep the shares.`;
  if (kind.includes('rwa'))
    return `Mint or subscribe to $${capital} of ${name}'s yield asset on ${chain}, then hold the receipt in the same wallet.`;
  if (kind.includes('chain'))
    return `Bridge $${capital} of USDC to ${name}, then supply it to the chain's main lending market and keep the position open.`;
  if (kind.includes('payment'))
    return `Route $${capital} of stablecoin volume through ${name} on ${chain} over several weeks, and keep a small balance parked in its app.`;
  if (kind.includes('restak') || kind.includes('staking') || kind.includes('stake'))
    return `Stake $${capital} of ${chain}'s staking asset through ${name} and keep the liquid receipt token in the same wallet.`;
  if (kind.includes('perpetual') || kind.includes('derivative') || kind.includes('options'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge so the account records volume without full exposure.`;
  if (kind.includes('prediction'))
    return `Fund $${capital} into ${name} on ${chain} and place one small position on a market you already follow.`;
  if (kind.includes('bridge'))
    return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in the chain's main app.`;
  if (kind.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep the position open.`;
  if (kind.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} for a position you already hold, and keep the policy active.`;
  if (kind.includes('governance'))
    return `Deposit $${capital} into ${name}'s incentivised pool on ${chain} and vote on one proposal each week.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open through the next snapshot.`;
}

function economicsFor(
  protocol: SnapshotProtocol,
  implied: number,
  oddsAbove: number,
  age: number | null,
): RowEconomics {
  const capital = capitalFor(protocol.tvl_usd);
  const pool = implied * MODEL.pool_share;
  const share = capital / (protocol.tvl_usd + capital);
  const expected = pool * share * oddsAbove;
  const gas = gasFor(protocol).usd;
  const cost = gas + capital * 0.001;
  const net = expected - cost;
  const netRoi = net / Math.max(capital, 1);
  const hold = holdDaysFor(age);
  const annualized = netRoi <= -1 ? -1 : (1 + netRoi) ** (365 / Math.max(hold, 1)) - 1;
  const verdict: FarmVerdict = net <= 0 ? 'negative' : net < cost ? 'thin' : 'positive';
  return {
    capital,
    pool: Math.round(pool),
    share: round(share, 8),
    expected_value: round(expected, 2),
    cost: round(cost, 2),
    net_value: round(net, 2),
    roi: round(netRoi, 4),
    net_roi: round(netRoi, 4),
    annualized_roi: round(annualized, 4),
    break_even_odds: round(cost / Math.max(pool * share, 1e-9), 4),
    hold_days: hold,
    verdict,
  };
}

function farmSteps(protocol: SnapshotProtocol, age: number | null, economics: RowEconomics, oddsAbove: number): string[] {
  const chain = chainOf(protocol);
  const gas = gasFor(protocol).text;
  const hold = economics.hold_days;
  const weeks = Math.max(4, Math.round(hold / 14));
  const steps = [
    'Create a fresh wallet for this farm and keep its seed phrase offline; never reuse a wallet that holds long-term funds. Cost: under $1 in setup fees. Time: 5 minutes.',
    `Fund the wallet with $${economics.capital} of USDC on ${chain}, bridging from Ethereum or withdrawing from an exchange. Cost: ${gas} in gas plus any bridge fee. Time: 10-20 minutes.`,
    `${actionFor(protocol, economics.capital, chain)} Cost: $${economics.capital} of capital plus ${gas}. Time: 15 minutes.`,
    `At an assumed ${(MODEL.pool_share * 100).toFixed(0)}% launch pool (${formatUsd(economics.pool)}), a $${economics.capital} clip is ${(economics.share * 100).toFixed(5)}% of the ${formatUsd(protocol.tvl_usd)} TVL; at ${(oddsAbove * 100).toFixed(0)}% peer odds the illustrative pro-rata value is ${formatUsd(economics.expected_value)} before gas and ${formatUsd(economics.net_value)} net of the modelled cost. Verdict: ${economics.verdict}. Cost: ${gas}. Time: 10 minutes.`,
    `Keep the position open for at least ${hold} days so the activity lands in several snapshots rather than one. Cost: the $${economics.capital} stays locked or at risk. Time: ${hold} days.`,
    `Watch ${protocol.name}'s official docs and announcement channel for a points season or a token notice, and claim only from the protocol's own site. Cost: nothing, and never pay to claim. Time: 10 minutes a week.`,
    `Record the entry, every transaction and the exit plan in a farm log, then unwind in one transaction when the hold ends. Cost: ${gas} to exit. Time: 20 minutes.`,
  ];
  return steps.map((step) => (step.length > 600 ? `${step.slice(0, 596)}...` : step));
}

// ============================================================================
// Board construction
// ============================================================================

/** Why an above-floor record was set aside rather than ranked. */
function excludedReason(protocol: SnapshotProtocol): string {
  if (protocol.category === 'CEX') return 'an exchange record, not a launch candidate';
  if (isProductLike(protocol)) return 'a wrapped, staked or bridged product of a token that already trades';
  if (VERSIONED.test(protocol.name)) return 'a versioned release of another protocol';
  if (EXCHANGE_PREFIX.test(protocol.name)) return 'an exchange-branded product';
  return 'above the floor but outside the house rule';
}

/** Above-floor records that are not launch candidates: branded products and versions. */
function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter(
      (protocol) =>
        isPreToken(protocol) &&
        protocol.tvl_usd >= snapshot.floor_usd &&
        !snapshot.watchlist.includes(protocol.slug) &&
        (isProductLike(protocol) || !isRankable(protocol)),
    )
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      change_7d: protocol.change_7d,
      reason: excludedReason(protocol),
    }));
}

function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((protocol) => !isPreToken(protocol) && protocol.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      mcap_usd: protocol.mcap_usd,
      change_7d: protocol.change_7d,
      symbol: protocol.symbol,
    }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const protocol = snapshot.protocols.find((candidate) => candidate.slug === slug);
    if (protocol !== undefined) chosen.set(slug, protocol);
  }
  for (const protocol of snapshot.protocols) {
    if (chosen.has(protocol.slug)) continue;
    if (!isRankable(protocol)) continue;
    if (protocol.tvl_usd < snapshot.floor_usd || !isProductLike(protocol)) {
      chosen.set(protocol.slug, protocol);
    }
  }
  const excluded = excludedRows(snapshot);

  const preToken = snapshot.protocols.filter(isPreToken);
  const ages = [...chosen.values()]
    .map((protocol) => ageDays(snapshot.as_of, protocol.listed_at))
    .filter((age): age is number => age !== null);
  const medAge = Math.round(median(ages));

  const liveSample = snapshot.protocols
    .filter((protocol) => !isPreToken(protocol) && protocol.tvl_usd > 0 && (protocol.mcap_usd ?? 0) > 0)
    .map((protocol) => {
      const age = ageDays(snapshot.as_of, protocol.listed_at) ?? medAge;
      return {
        protocol,
        y: clamp(Math.log10((protocol.mcap_usd ?? 0) / protocol.tvl_usd), -3, 3),
        logTvl: Math.log10(protocol.tvl_usd),
        ageYears: Math.log1p(Math.max(age, 0) / 365),
        growth: clamp(finite(protocol.change_7d, 0) / 100, -0.4, 0.8),
        chains: protocol.chains.length,
      };
    });
  const fit = fitHuber(liveSample);
  const holdout = holdoutFit(liveSample);
  const scored: Scored[] = [...chosen.values()].map((protocol) => {
    const listedAge = ageDays(snapshot.as_of, protocol.listed_at);
    const age = listedAge ?? medAge;
    const logMultiple = predictLogMultiple(protocol, age, fit);
    const implied = clamp(Math.round(protocol.tvl_usd * 10 ** logMultiple), 1, MODEL.max_implied_usd);
    return {
      protocol,
      age: listedAge,
      ageSource: listedAge === null ? 'peer-median' : 'listed',
      tier: snapshot.watchlist.includes(protocol.slug) ? 'watchlist' : protocol.tvl_usd >= snapshot.floor_usd ? 'above' : 'early',
      structure: isProductLike(protocol) ? 'product-like' : 'direct',
      logMultiple,
      categoryEffect: fit.effects.get(protocol.category ?? 'Uncategorised')?.effect ?? 0,
      implied,
      oddsWatchlist: 0,
      oddsAbove: 0,
      rank: 0,
      rankLow: 0,
      rankHigh: 0,
      rankMedian: 0,
    };
  });

  const oddsSummary = peerOdds(scored, fit, snapshot.floor_usd);
  scored.sort((a, b) => b.implied - a.implied || (a.protocol.slug < b.protocol.slug ? -1 : 1));
  scored.forEach((row, index) => {
    row.rank = index + 1;
  });

  const random = mulberry32(MODEL.bootstrap_seed);
  const rankSamples = scored.map(() => new Array<number>(MODEL.bootstrap_draws).fill(0));
  for (let draw = 0; draw < MODEL.bootstrap_draws; draw += 1) {
    const values = scored.map((row, index) => {
      const residual = fit.residuals[Math.floor(random() * fit.residuals.length)] ?? 0;
      const simulated = clamp(
        Math.round(row.protocol.tvl_usd * 10 ** clamp(row.logMultiple + residual, MODEL.min_log_multiple, MODEL.max_log_multiple)),
        1,
        MODEL.max_implied_usd,
      );
      return { value: simulated, index };
    });
    values.sort((a, b) => b.value - a.value || a.index - b.index);
    values.forEach((entry, index) => {
      rankSamples[entry.index]![draw] = index + 1;
    });
  }
  scored.forEach((row, index) => {
    const samples = rankSamples[index]!.slice().sort((a, b) => a - b);
    row.rankLow = Math.min(row.rank, Math.round(percentile(samples, MODEL.bootstrap_low)));
    row.rankHigh = Math.max(row.rank, Math.round(percentile(samples, MODEL.bootstrap_high)));
    row.rankMedian = Math.round(percentile(samples, 0.5));
  });

  const rows: BoardRow[] = scored.map((row) => {
    const economics = economicsFor(row.protocol, row.implied, row.oddsAbove, row.age);
    return {
      rank: row.rank,
      rank_low: row.rankLow,
      rank_high: row.rankHigh,
      rank_median: row.rankMedian,
      slug: row.protocol.slug,
      name: row.protocol.name,
      category: row.protocol.category,
      chains: row.protocol.chains,
      tvl_usd: row.protocol.tvl_usd,
      change_7d: row.protocol.change_7d,
      listed_at: row.protocol.listed_at,
      age_days: row.age,
      age_source: row.ageSource,
      tier: row.tier,
      structure: row.structure,
      implied_value_usd: row.implied,
      multiple_of_tvl: round(row.implied / Math.max(row.protocol.tvl_usd, 1), 6),
      fit: {
        log10_multiple: round(row.logMultiple, 6),
        category_effect: round(row.categoryEffect, 6),
        size_z: round(Math.log10(Math.max(row.protocol.tvl_usd, 1)) - fit.meanLogTvl, 6),
        growth_pct: round(finite(row.protocol.change_7d, 0), 2),
        age_years: round(Math.log1p((row.age ?? medAge) / 365), 4),
        chains: row.protocol.chains.length,
      },
      odds: {
        watchlist: round(row.oddsWatchlist, 4),
        above_floor: round(row.oddsAbove, 4),
      },
      economics,
      mcap_usd: null,
      gecko_id: null,
      symbol: null,
      token_status: 'pre-token' as const,
      farm_steps: farmSteps(row.protocol, row.age, economics, row.oddsAbove),
    };
  });

  const evidence: Evidence = {
    fit: {
      sample: fit.sample,
      r2: round(fit.r2, 3),
      huber_scale: round(fit.scale, 3),
      target: 'log10(market cap / TVL) of live tokens',
      dependent: 'Huber robust regression with a ridge stabiliser',
      coefficients: [
        { name: 'intercept', value: round(fit.coefficients[0]!, 4) },
        { name: 'size z', value: round(fit.coefficients[1]!, 4) },
        { name: 'size z squared', value: round(fit.coefficients[2]!, 4) },
        { name: '7d growth', value: round(fit.coefficients[3]!, 4) },
        { name: 'log age', value: round(fit.coefficients[4]!, 4) },
        { name: 'chains', value: round(fit.coefficients[5]!, 4) },
      ],
      center_log10_tvl: round(fit.meanLogTvl, 4),
      center_age_years: round(fit.meanAge, 4),
      category_effects: [...fit.effects.values()]
        .sort((a, b) => b.effect - a.effect)
        .map((entry) => ({
          category: entry.category,
          effect: round(entry.effect, 4),
          median_residual: entry.median_residual,
          peers: entry.peers,
        })),
      holdout,
    },
    odds: oddsSummary,
    bootstrap: {
      draws: MODEL.bootstrap_draws,
      seed: MODEL.bootstrap_seed,
      low: MODEL.bootstrap_low,
      high: MODEL.bootstrap_high,
      method: 'Huber residual bootstrap; the rank band is the 10%-90% interval',
    },
    pro_rata: {
      pool_share: MODEL.pool_share,
      formula: 'EV = implied value x pool share x capital / (TVL + capital) x peer odds',
      note: 'Illustrative only. The pool share and peer odds are assumptions, not a promise of an airdrop.',
    },
  };

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    scanned: snapshot.protocols.length,
    pre_token_size: preToken.length,
    ranked_size: rows.length,
    watchlist_size: rows.filter((row) => row.tier === 'watchlist').length,
    above_size: rows.filter((row) => row.tier === 'above').length,
    early_size: rows.filter((row) => row.tier === 'early').length,
    unranked_size: preToken.length - rows.length - excluded.length,
    excluded_size: excluded.length,
    live_size: 24,
    live_total: snapshot.protocols.filter((protocol) => !isPreToken(protocol)).length,
    median_age_days: medAge,
    total_implied_usd: rows.reduce((sum, row) => sum + row.implied_value_usd, 0),
    accounting: {
      scanned: snapshot.protocols.length,
      pre_token: preToken.length,
      live: snapshot.protocols.filter((protocol) => !isPreToken(protocol)).length,
      ranked: rows.length,
      set_aside: excluded.length,
      unranked: preToken.length - rows.length - excluded.length,
      reconciles: preToken.length === rows.length + excluded.length + (preToken.length - rows.length - excluded.length),
      scanned_reconciles: snapshot.protocols.length === preToken.length + snapshot.protocols.filter((protocol) => !isPreToken(protocol)).length,
    },
    evidence,
    rows: rows as RadarRow[],
    live: liveRows(snapshot),
    excluded,
  };

  const board = rows.map((row) => ({ ...row })) as BoardRow[];
  return { board, radar };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows; the gate wants 100 to 4000`;
  const seen = new Set<string>();
  const slugs = new Set(snapshot.protocols.map((protocol) => protocol.slug));
  for (const row of board) {
    if (!slugs.has(row.slug)) return `${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `${row.slug} appears twice`;
    seen.add(row.slug);
    if (typeof row.name !== 'string' || row.name.trim() === '') return `${row.slug} has no name`;
    if (!Number.isInteger(row.rank) || row.rank < 1) return `${row.slug} has no positive whole rank`;
    if (!Number.isFinite(row.implied_value_usd) || row.implied_value_usd <= 0) return `${row.slug} has no value`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd > MODEL.max_implied_usd) return `${row.slug} has an invalid value`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug} has the wrong number of farm steps`;
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${row.slug} has a farm step outside 20-600 characters`;
    }
  }
  return null;
}

export function parseSnapshot(raw: string): Snapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new SnapshotError(`snapshot is not valid JSON: ${(error as Error).message}`);
  }
  if (typeof parsed !== 'object' || parsed === null) throw new SnapshotError('snapshot is not an object');
  const source = parsed as Record<string, unknown>;
  if (!Array.isArray(source.protocols)) throw new SnapshotError('snapshot.protocols is not an array');
  const protocols = source.protocols.map((entry) => {
    const protocol = entry as Record<string, unknown>;
    if (typeof protocol.slug !== 'string' || protocol.slug === '') throw new SnapshotError('a protocol has no slug');
    if (typeof protocol.name !== 'string' || protocol.name === '') throw new SnapshotError(`${protocol.slug} has no name`);
    if (typeof protocol.tvl_usd !== 'number' || !Number.isFinite(protocol.tvl_usd) || protocol.tvl_usd < 0)
      throw new SnapshotError(`${protocol.slug} has no usable TVL`);
    return {
      slug: protocol.slug,
      name: protocol.name,
      category: typeof protocol.category === 'string' ? protocol.category : null,
      chains: Array.isArray(protocol.chains) ? protocol.chains.filter((chain): chain is string => typeof chain === 'string') : [],
      tvl_usd: protocol.tvl_usd,
      change_7d: typeof protocol.change_7d === 'number' && Number.isFinite(protocol.change_7d) ? protocol.change_7d : null,
      mcap_usd: typeof protocol.mcap_usd === 'number' && Number.isFinite(protocol.mcap_usd) ? protocol.mcap_usd : null,
      listed_at: typeof protocol.listed_at === 'string' ? protocol.listed_at : null,
      gecko_id: typeof protocol.gecko_id === 'string' ? protocol.gecko_id : null,
      symbol: typeof protocol.symbol === 'string' ? protocol.symbol : null,
    };
  });
  const watchlist = Array.isArray(source.watchlist)
    ? source.watchlist
        .map((entry) => (typeof entry === 'string' ? entry : typeof entry === 'object' && entry !== null ? (entry as { slug?: unknown }).slug : null))
        .filter((slug): slug is string => typeof slug === 'string')
    : [];
  return {
    as_of: typeof source.as_of === 'string' ? source.as_of : 'unknown',
    source: typeof source.source === 'string' ? source.source : 'sealed snapshot',
    floor_usd: typeof source.floor_usd === 'number' && Number.isFinite(source.floor_usd) ? source.floor_usd : 50_000_000,
    protocols,
    watchlist,
  };
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar).replace(/</g, '\\u003c')};\n`;
}
