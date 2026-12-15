import { createHash } from 'node:crypto';

/**
 * Deterministic bucketing algorithm for percentage rollouts:
 *
 * input  = flag.salt + ":" + bucketKeyValue (e.g. "k9x2:user-123")
 * hash   = SHA-256(input)
 * n      = first 4 bytes of hash read as an unsigned 32-bit integer (big-endian)
 * bucket = n mod 10000 (range 0..9999)
 *
 * Guarantees:
 * 1. Deterministic: Identical (salt, key) always results in the identical bucket.
 * 2. Monotonic rollout: Increasing rollout percentage strictly adds users without displacing existing users.
 * 3. Salt independence: Random salt per flag decorrelates assignments across flags.
 * 4. Low modulo bias: 2^32 mod 10000 has ~0.0002% maximum theoretical distortion.
 */
export function bucket(salt: string, keyValue: string): number {
  const input = `${salt}:${keyValue}`;
  const hash = createHash('sha256').update(input).digest();
  // Read first 4 bytes as unsigned 32-bit big-endian integer
  const n = hash.readUInt32BE(0);
  return n % 10000;
}

/**
 * Computes a deterministic, variant-specific uniform random variate u in (0, 1]
 * keyed by (salt, keyValue, variantKey) for Weighted Rendezvous (HRW) multi-variant allocation.
 */
export function uniformVariantScore(salt: string, keyValue: string, variantKey: string): number {
  const input = `${salt}:${keyValue}:v:${variantKey}`;
  const hash = createHash('sha256').update(input).digest();
  const n = hash.readUInt32BE(0);
  // Strictly positive in (0, 1] so -Math.log(u) is always finite
  return (n + 1) / 4294967296;
}
