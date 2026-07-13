/**
 * IF-03-05 — Prompt registry. Loads the active system prompt from a
 * versioned markdown file and exposes the user-prompt builder.
 *
 * To A/B test a new system prompt:
 * 1. Copy `system.v1.md` to `system.v2.md`, tweak the wording.
 * 2. Change `ACTIVE_PROMPT_VERSION` below.
 * 3. Run `pnpm eval-prompts` to compare pass-rates against the golden set.
 *
 * Rollback = flip `ACTIVE_PROMPT_VERSION` back. No code change required.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export { buildUserPrompt } from './user';

export const ACTIVE_PROMPT_VERSION = 'v1' as const;

export type PromptVersion = 'v1' | 'v2';

export function getSystemPrompt(version: PromptVersion = ACTIVE_PROMPT_VERSION): string {
  // Resolve via `process.cwd()` rather than `__dirname`. In Next.js 15 the
  // server-action bundles are emitted under `.next/server/app/<route>/`, so
  // `__dirname` of the compiled module points there — NOT to the original
  // `lib/prompts/` source dir, and `system.v1.md` is not co-located. CWD is
  // the project root in `next dev`, `next start`, the eval-prompts script,
  // and the standalone build, so a CWD-relative path is portable.
  const path = join(process.cwd(), 'lib', 'prompts', `system.${version}.md`);
  const raw = readFileSync(path, 'utf8');
  // The .md file starts with a `# Title` heading + a > ... attribution block
  // for human readers. The LLM should NOT see those — strip everything from
  // the first `---` divider to the next `---`, then trim.
  const fenced = raw.split('---');
  // Format: [preamble, header-block, body]. We want body only.
  return (fenced[2] ?? raw).trim();
}

/**
 * Available prompt versions — used by the eval script to run all of them
 * against the golden set and report per-version pass rates.
 */
export const ALL_PROMPT_VERSIONS: readonly PromptVersion[] = ['v1'] as const;