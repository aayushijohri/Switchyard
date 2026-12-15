import { z } from 'zod';
import { ValidationError } from '../../lib/errors.js';

export const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;
export const MAX_TELEMETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_TELEMETRY_LATE_ARRIVAL_MS = 6 * 60 * 60 * 1000;

export const TelemetryMetricSchema = z.enum(['error_rate', 'latency_p95_ms', 'evaluation_error_rate']);

export const HistogramBucketsSchema = z.object({
  alpha: z.number().finite().min(0.005).max(0.1).default(0.02),
  buckets: z
    .record(z.string(), z.number().int().min(1).max(10_000_000))
    .refine(
      (buckets) =>
        Object.keys(buckets).every((k) => {
          if (k === 'zero') return true;
          if (!/^-?\d+$/.test(k)) return false;
          const idx = Number(k);
          return Number.isSafeInteger(idx) && idx >= -10_000 && idx <= 10_000;
        }),
      'Histogram bucket keys must be "zero" or bounded integer bin indices [-10000, 10000]'
    ),
});

export type LatencySketch = z.infer<typeof HistogramBucketsSchema>;

/**
 * Encodes raw latency observations (in ms) into a mergeable logarithmic DDSketch.
 * Bin k represents [gamma^(k-1), gamma^k] where gamma = (1 + alpha) / (1 - alpha).
 */
export function buildLatencyHistogram(latenciesMs: number[], alpha = 0.02): LatencySketch {
  const gamma = (1 + alpha) / (1 - alpha);
  const logGamma = Math.log(gamma);
  const buckets: Record<string, number> = {};
  for (const raw of latenciesMs) {
    if (!Number.isFinite(raw) || raw < 0) continue;
    const key = raw < 0.001 ? 'zero' : String(Math.ceil(Math.log(raw) / logGamma));
    buckets[key] = (buckets[key] || 0) + 1;
  }
  return { alpha, buckets };
}

/**
 * Merges multiple non-overlapping DDSketch histograms and computes an exact quantile (e.g. p95)
 * across the combined distribution without ever averaging percentile values.
 */
export function computeQuantileFromSketches(
  sketches: LatencySketch[],
  quantile = 0.95
): { value: number; totalSamples: number } {
  if (sketches.length === 0) {
    return { value: 0, totalSamples: 0 };
  }
  const alpha = sketches[0]!.alpha;
  const gamma = (1 + alpha) / (1 - alpha);
  const merged = new Map<string, number>();
  let totalSamples = 0;

  for (const sketch of sketches) {
    if (Math.abs(sketch.alpha - alpha) > 1e-6) {
      throw new ValidationError('Cannot merge DDSketch histograms with mismatched alpha parameters');
    }
    for (const [bin, count] of Object.entries(sketch.buckets)) {
      merged.set(bin, (merged.get(bin) || 0) + count);
      totalSamples += count;
    }
  }

  if (totalSamples === 0) {
    return { value: 0, totalSamples: 0 };
  }

  const targetRank = Math.ceil(quantile * totalSamples);
  const zeroCount = merged.get('zero') || 0;
  if (zeroCount >= targetRank) {
    return { value: 0, totalSamples };
  }

  const numericBins = Array.from(merged.entries())
    .filter(([k]) => k !== 'zero')
    .map(([k, count]) => ({ index: Number(k), count }))
    .filter((entry) => Number.isFinite(entry.index))
    .sort((a, b) => a.index - b.index);

  let running = zeroCount;
  for (const bin of numericBins) {
    running += bin.count;
    if (running >= targetRank) {
      const value = (2 * Math.pow(gamma, bin.index)) / (gamma + 1);
      return { value: Number(value.toFixed(4)), totalSamples };
    }
  }

  const last = numericBins[numericBins.length - 1];
  const fallback = last ? (2 * Math.pow(gamma, last.index)) / (gamma + 1) : 0;
  return { value: Number(fallback.toFixed(4)), totalSamples };
}

export interface TelemetryCandidateSample {
  reporterId?: string;
  variantKey?: string | null;
  value: number;
  sampleSize: number;
  histogramBuckets: unknown;
  windowStart: Date;
  windowEnd: Date;
}

export interface TelemetryWindowMetricResult {
  source: 'sdk_telemetry' | 'none';
  aggregationMethod:
    | 'ddsketch_merged'
    | 'single_window_authoritative'
    | 'latest_non_overlapping_window'
    | 'worst_reporter_latest_p95'
    | 'sample_weighted_rate'
    | 'none';
  observedValue: number | null;
  sampleSize: number;
  latestSampleAt: string | null;
  variantBreakdown?: Record<string, { observedValue: number; sampleSize: number }>;
}

/**
 * Computes statistically defensible metric aggregates inside [now - windowMinutes, now]
 * strictly from verified non-overlapping granular `telemetry_samples`.
 */
export function computeTelemetryMetricFromCandidates(
  metricName: string,
  windowMinutes: number,
  candidateSamples: TelemetryCandidateSample[],
  nowMs = Date.now(),
  rearmedAt?: Date | null
): TelemetryWindowMetricResult {
  const windowDurationMs = windowMinutes * 60 * 1000;
  const windowCutoff = new Date(nowMs - windowDurationMs);
  const futureCutoff = new Date(nowMs + MAX_FUTURE_CLOCK_SKEW_MS);

  const rearmBoundaryActive = Boolean(rearmedAt && rearmedAt > windowCutoff);
  const effectiveCutoff = rearmBoundaryActive ? rearmedAt! : windowCutoff;
  const startToleranceCutoff = rearmBoundaryActive ? effectiveCutoff : new Date(windowCutoff.getTime() - 2000);

  const samples = candidateSamples.filter((s) => {
    if (s.windowStart < startToleranceCutoff) return false;
    if (s.windowEnd < effectiveCutoff || s.windowEnd > futureCutoff) return false;
    const spanMs = s.windowEnd.getTime() - s.windowStart.getTime();
    return spanMs > 0 && spanMs <= windowDurationMs + 1000;
  });

  if (samples.length === 0) {
    return {
      source: 'none',
      aggregationMethod: 'none',
      observedValue: null,
      sampleSize: 0,
      latestSampleAt: null,
    };
  }

  const byVariant = new Map<string, TelemetryCandidateSample[]>();
  for (const s of samples) {
    if (!s.variantKey) continue;
    const arr = byVariant.get(s.variantKey) ?? [];
    arr.push(s);
    byVariant.set(s.variantKey, arr);
  }
  let variantBreakdown: Record<string, { observedValue: number; sampleSize: number }> | undefined;
  if (byVariant.size > 0) {
    variantBreakdown = {};
    for (const [vKey, vSamples] of byVariant.entries()) {
      if (metricName === 'latency_p95_ms') {
        const sketches: LatencySketch[] = [];
        let validSketches = true;
        for (const s of vSamples) {
          const parsed = s.histogramBuckets ? HistogramBucketsSchema.safeParse(s.histogramBuckets) : null;
          if (parsed?.success) sketches.push(parsed.data);
          else {
            validSketches = false;
            break;
          }
        }
        if (validSketches && sketches.length > 0) {
          const merged = computeQuantileFromSketches(sketches, 0.95);
          variantBreakdown[vKey] = { observedValue: merged.value, sampleSize: merged.totalSamples };
        } else {
          const latest = vSamples[0]!;
          variantBreakdown[vKey] = { observedValue: latest.value, sampleSize: latest.sampleSize };
        }
      } else {
        let vTotal = 0;
        let vSum = 0;
        for (const s of vSamples) {
          vTotal += s.sampleSize;
          vSum += s.value * s.sampleSize;
        }
        variantBreakdown[vKey] = {
          observedValue: vTotal > 0 ? Number((vSum / vTotal).toFixed(4)) : 0,
          sampleSize: vTotal,
        };
      }
    }
  }

  if (metricName === 'latency_p95_ms') {
    const parsedSketches: LatencySketch[] = [];
    let allHaveSketches = true;

    for (const s of samples) {
      if (s.histogramBuckets && typeof s.histogramBuckets === 'object') {
        const parsed = HistogramBucketsSchema.safeParse(s.histogramBuckets);
        if (parsed.success) {
          parsedSketches.push(parsed.data);
          continue;
        }
      }
      allHaveSketches = false;
      break;
    }

    if (allHaveSketches && parsedSketches.length > 0) {
      const { value, totalSamples } = computeQuantileFromSketches(parsedSketches, 0.95);
      return {
        source: 'sdk_telemetry',
        aggregationMethod: 'ddsketch_merged',
        observedValue: value,
        sampleSize: totalSamples,
        latestSampleAt: samples[0]!.windowEnd.toISOString(),
        ...(variantBreakdown ? { variantBreakdown } : {}),
      };
    }

    const latestPerReporter = new Map<string, TelemetryCandidateSample>();
    for (const s of samples) {
      const rep = s.reporterId || 'default';
      const prev = latestPerReporter.get(rep);
      if (!prev || s.windowEnd > prev.windowEnd) {
        latestPerReporter.set(rep, s);
      }
    }
    const reporterWindows = Array.from(latestPerReporter.values());
    let worstValue = 0;
    let combinedSamples = 0;
    for (const rw of reporterWindows) {
      if (rw.value > worstValue) worstValue = rw.value;
      combinedSamples += rw.sampleSize;
    }

    return {
      source: 'sdk_telemetry',
      aggregationMethod:
        reporterWindows.length > 1
          ? 'worst_reporter_latest_p95'
          : samples.length === 1
          ? 'single_window_authoritative'
          : 'latest_non_overlapping_window',
      observedValue: worstValue,
      sampleSize: combinedSamples,
      latestSampleAt: samples[0]!.windowEnd.toISOString(),
      ...(variantBreakdown ? { variantBreakdown } : {}),
    };
  }

  let totalSamples = 0;
  let totalErrors = 0;
  for (const s of samples) {
    totalSamples += s.sampleSize;
    totalErrors += s.value * s.sampleSize;
  }

  return {
    source: 'sdk_telemetry',
    aggregationMethod: 'sample_weighted_rate',
    observedValue: totalSamples > 0 ? Number((totalErrors / totalSamples).toFixed(4)) : null,
    sampleSize: totalSamples,
    latestSampleAt: samples[0]!.windowEnd.toISOString(),
    ...(variantBreakdown ? { variantBreakdown } : {}),
  };
}
