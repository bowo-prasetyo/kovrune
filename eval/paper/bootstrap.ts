// Cluster bootstrap for the paper's rates (answer to a reader's review, point D). Questions about the same
// document are not independent, so a Wilson interval, which treats each answer as its own Bernoulli trial,
// can be too narrow. These resample whole clusters (documents, or QASPER papers) with replacement and read
// the 2.5th and 97.5th percentiles of the statistic over the resamples. No model.

/** One cluster's counts: `num` of `den` (for false reassurance, wrong backed answers of backed answers). */
export interface RatioCluster {
  num: number;
  den: number;
}

/** One cluster's paired counts for two runs of the same questions: right in run a, right in run b, questions. */
export interface PairedCluster {
  a: number;
  b: number;
  n: number;
}

/** A small seeded generator (mulberry32), so every interval rebuilds exactly. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

/** The statistic on each of `reps` resamples of the clusters, in draw order (NaN where it is undefined). */
function resample<T>(clusters: T[], stat: (pick: T[]) => number | undefined, reps: number, seed: number): number[] {
  const random = seeded(seed);
  const out: number[] = [];
  for (let r = 0; r < reps; r++) {
    const pick: T[] = [];
    for (let i = 0; i < clusters.length; i++) pick.push(clusters[Math.floor(random() * clusters.length)]!);
    out.push(stat(pick) ?? Number.NaN);
  }
  return out;
}

const sortedDefined = (values: number[]) => values.filter((v) => !Number.isNaN(v)).sort((x, y) => x - y);

const ratio = (pick: RatioCluster[]) => {
  let num = 0;
  let den = 0;
  for (const c of pick) {
    num += c.num;
    den += c.den;
  }
  return den === 0 ? undefined : num / den;
};

/** 95% percentile interval of sum(num) / sum(den) over cluster resamples, as shares. */
export function clusterRatioInterval(clusters: RatioCluster[], reps = 10000, seed = 1): [number, number] {
  const values = sortedDefined(resample(clusters, ratio, reps, seed));
  return [percentile(values, 0.025), percentile(values, 0.975)];
}

/**
 * 95% interval of the difference in success rate between two runs of the same questions (b minus a), resampling
 * clusters with both runs' answers together, and the share of resamples on the other side of zero, doubled: a
 * two-sided bootstrap p-value, at best 2 / reps.
 */
export function clusterPairedDifference(clusters: PairedCluster[], reps = 10000, seed = 1): { interval: [number, number]; p: number } {
  const diff = (pick: PairedCluster[]) => {
    let a = 0;
    let b = 0;
    let n = 0;
    for (const c of pick) {
      a += c.a;
      b += c.b;
      n += c.n;
    }
    return n === 0 ? undefined : (b - a) / n;
  };
  const values = sortedDefined(resample(clusters, diff, reps, seed));
  const below = values.filter((v) => v <= 0).length;
  const above = values.filter((v) => v >= 0).length;
  const p = Math.min(1, (2 * Math.max(1, Math.min(below, above))) / values.length);
  return { interval: [percentile(values, 0.025), percentile(values, 0.975)], p };
}

/** 95% interval of the difference of two ratios from independent cluster sets (y minus x). */
export function clusterRatioDifference(x: RatioCluster[], y: RatioCluster[], reps = 10000, seed = 1): [number, number] {
  const xs = resample(x, ratio, reps, seed);
  const ys = resample(y, ratio, reps, seed + 1);
  const diffs = sortedDefined(xs.map((v, i) => ys[i]! - v));
  return [percentile(diffs, 0.025), percentile(diffs, 0.975)];
}

/** Groups items by key into ratio clusters. */
export function ratioClusters<T>(items: T[], key: (item: T) => string, inNum: (item: T) => boolean, inDen: (item: T) => boolean): RatioCluster[] {
  const map = new Map<string, RatioCluster>();
  for (const item of items) {
    const k = key(item);
    const c = map.get(k) ?? { num: 0, den: 0 };
    map.set(k, c);
    if (inDen(item)) {
      c.den++;
      if (inNum(item)) c.num++;
    }
  }
  return [...map.values()];
}
