#!/usr/bin/env -S npx tsx
/**
 * IF-03-05 — `pnpm eval-prompts`: run every prompt version against the
 * golden set and report per-version pass-rate + per-case failures.
 *
 * Exits non-zero if any version fails its golden set. Designed to be wired
 * into CI so prompt regressions block merges.
 *
 * Usage:
 *   pnpm eval-prompts                  # run all versions
 *   pnpm eval-prompts --version=v1     # run a specific version
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnthropicProvider } from '../lib/llm-provider';
import { ACTIVE_PROMPT_VERSION, ALL_PROMPT_VERSIONS, getSystemPrompt, buildUserPrompt } from '../lib/prompts';
import { taxonomyForPrompt } from '../lib/prompts/taxonomy';
import { SUGGEST_TAGS_SCHEMA, type SuggestTagsRawOutput } from '../lib/ai-schemas';
import { listTags } from '../lib/taxonomy';

interface ExpectedTag {
  dimension: string;
  slug: string;
}

interface GoldenCase {
  name: string;
  description: string;
  readme: string;
  language?: string;
  topics?: string[];
  license?: string;
  stars?: number;
  pushedAt?: string;
  expected: {
    mustInclude: ExpectedTag[];
    mustNotInclude: ExpectedTag[];
    rationaleSignalCheck: string;
  };
}

interface EvalResult {
  case: string;
  passed: boolean;
  failures: string[];
}

function parseAndValidate(rawText: string): SuggestTagsRawOutput | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (e) {
    return { error: `JSON parse failed: ${(e as Error).message}` };
  }
  // Lightweight shape check — full Zod validation would also work, but we
  // don't want to import the runtime schema in the eval script (pulls in zod).
  if (typeof parsed !== 'object' || parsed === null) return { error: 'not an object' };
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.tags)) return { error: 'missing tags array' };
  if (typeof obj.needsReview !== 'boolean') return { error: 'missing needsReview' };
  return parsed as SuggestTagsRawOutput;
}

async function evalVersion(version: string, goldenPath: string): Promise<EvalResult[]> {
  const golden: GoldenCase[] = JSON.parse(readFileSync(goldenPath, 'utf8'));
  const tags = await listTags();
  const taxonomyResult = await taxonomyForPrompt(tags);
  const systemPrompt = getSystemPrompt(version as 'v1');
  const provider = new AnthropicProvider();

  const results: EvalResult[] = [];
  for (const c of golden) {
    const userPrompt = buildUserPrompt(
      {
        repoTitle: c.name,
        description: c.description,
        readme: c.readme,
        topics: c.topics ?? [],
        language: c.language ?? null,
        license: c.license ?? null,
        stars: c.stars,
        pushedAt: c.pushedAt,
      },
      taxonomyResult.text,
    );

    let raw: SuggestTagsRawOutput;
    try {
      const response = await provider.structuredCall({
        model: 'claude-haiku-4-5',
        system: systemPrompt,
        user: userPrompt,
        maxTokens: 1024,
        jsonSchema: SUGGEST_TAGS_SCHEMA as unknown as Record<string, unknown>,
        cacheControl: true,
      });
      const parsed = parseAndValidate(response.text);
      if ('error' in parsed) {
        results.push({ case: c.name, passed: false, failures: [parsed.error] });
        continue;
      }
      raw = parsed;
    } catch (e) {
      results.push({ case: c.name, passed: false, failures: [`LLM call failed: ${(e as Error).message}`] });
      continue;
    }

    const failures: string[] = [];
    const have = (dim: string, slug: string) =>
      raw.tags.some((t) => t.dimension === dim && t.slug === slug);

    for (const want of c.expected.mustInclude) {
      if (!have(want.dimension, want.slug)) {
        failures.push(`expected ${want.dimension}:${want.slug} but not emitted`);
      }
    }
    for (const forbid of c.expected.mustNotInclude) {
      if (have(forbid.dimension, forbid.slug)) {
        failures.push(`forbidden ${forbid.dimension}:${forbid.slug} was emitted`);
      }
    }
    const allRationales = raw.tags.map((t) => t.rationale ?? '').join(' ');
    if (!/embedding|transformer|grep|search|diffusion|image/i.test(allRationales)) {
      failures.push(`rationales lack specific signal: ${c.expected.rationaleSignalCheck}`);
    }

    results.push({ case: c.name, passed: failures.length === 0, failures });
  }
  return results;
}

async function main() {
  const versionFlag = process.argv.find((a) => a.startsWith('--version='));
  const onlyVersion = versionFlag ? versionFlag.split('=')[1] : null;
  const versions = onlyVersion ? [onlyVersion] : [...ALL_PROMPT_VERSIONS];

  const goldenPath = join(__dirname, '..', 'lib', 'prompts', '__tests__', 'golden', 'repos.json');
  let anyFailed = false;
  for (const v of versions) {
    console.log(`\n=== ${v} ${v === ACTIVE_PROMPT_VERSION ? '(ACTIVE)' : ''} ===`);
    const results = await evalVersion(v, goldenPath);
    let passed = 0;
    for (const r of results) {
      const tag = r.passed ? '✓' : '✗';
      console.log(`  ${tag} ${r.case}${r.failures.length ? ': ' + r.failures.join('; ') : ''}`);
      if (r.passed) passed++;
    }
    const rate = results.length === 0 ? 0 : Math.round((passed / results.length) * 100);
    console.log(`  pass-rate: ${passed}/${results.length} (${rate}%)`);
    if (passed < results.length) anyFailed = true;
  }
  process.exit(anyFailed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});