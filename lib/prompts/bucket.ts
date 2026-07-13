import { ALL_PROMPT_VERSIONS, type PromptVersion } from './index';

/**
 * IF-03-07 — A/B traffic bucketing for prompt versions.
 *
 * Picks a `PromptVersion` for a given bucket key (typically the repo
 * slug). The same key always returns the same version unless the
 * `CURIO_PROMPT_VERSION_OVERRIDE` env var forces a different choice.
 *
 * Resolution order:
 *   1. `CURIO_PROMPT_VERSION_OVERRIDE` env var — used for: regression
 *      testing a specific version, emergency rollback, debugging one
 *      user's request. Unknown override values are ignored (logged +
 *      fall through to hash bucketing) so a typo can't break the LLM
 *      call path.
 *   2. Deterministic hash of the key mod the number of versions.
 *      With `ALL_PROMPT_VERSIONS = ['v1']` this collapses to `v1` for
 *      every key (still a useful guarantee before a second version
 *      is introduced).
 *
 * The hash is FNV-1a 32-bit, computed without any crypto dependency.
 * Distribution isn't cryptographically uniform across all key
 * lengths but is more than random enough for A/B traffic split
 * (the eval pipeline correlates pass-rate per bucket — see
 * `pnpm eval-prompts`).
 *
 * Every call emits an `info`-level log line silenced by
 * `CURIO_LLM_LOG=silent`. The log carries `key → version` so the
 * eval pipeline can post-hoc attribute a particular suggestion back
 * to the bucket that produced it.
 */
export function pickPromptVersion(key: string): PromptVersion {
  const override = process.env.CURIO_PROMPT_VERSION_OVERRIDE;
  if (override) {
    if ((ALL_PROMPT_VERSIONS as readonly string[]).includes(override)) {
      // eslint-disable-next-line no-console
      console.info(
        `[prompt-bucket] key=${key} → ${override} (via CURIO_PROMPT_VERSION_OVERRIDE)`,
      );
      return override as PromptVersion;
    }
    // Unknown override — log and fall through to hash bucketing so a
    // typo doesn't break the call path.
    // eslint-disable-next-line no-console
    console.warn(
      `[prompt-bucket] CURIO_PROMPT_VERSION_OVERRIDE="${override}" is not a known version; falling back to hash bucket`,
    );
  }
  const hash = fnv1a32(key);
  const idx = hash % ALL_PROMPT_VERSIONS.length;
  const picked = ALL_PROMPT_VERSIONS[idx]!;
  // eslint-disable-next-line no-console
  console.info(
    `[prompt-bucket] key=${key} → ${picked} (hash=0x${hash.toString(16).padStart(8, '0')})`,
  );
  return picked;
}

/** FNV-1a 32-bit hash. Public so tests can pin exact bucket boundaries. */
export function fnv1a32(s: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}