import { z } from 'zod';
import type { Dimension } from './tag-types';

/**
 * Zod schema for a repo's `notes.md` frontmatter.
 *
 * M11-T1 companion to `lib/info-schema.ts`. This is the **editable** half
 * of the new split: every field here is either user-owned or LLM-derived,
 * and re-fetching GitHub data MUST NOT touch it.
 *
 * Layout:
 * - **Frontmatter** (this schema): the structured, machine-editable
 *   fields — tags, review status, priority, related repos, LLM bookkeeping.
 * - **Body** (free-form Markdown): the user's notes, treated as a string
 *   by the parser (no frontmatter schema constraint).
 *
 * Existence contract:
 * - `notes.md` is **created lazily** — the first time the user adds a tag,
 *   sets a rating, or writes a note body. A bare `<slug>/info.json` with no
 *   user edits has no `notes.md` sibling.
 * - `notes.md` is **deleted (rm) when emptied** — once the user removes
 *   the last tag and clears the body, the file is removed instead of being
 *   rewritten as an empty frontmatter + empty body. This keeps the
 *   on-disk tree honest: "no notes.md" always means "no user input here".
 *
 * The body itself is just a string from the store's perspective; gray-matter
 * handles the split. `parseNotesMd` returns the body verbatim, so callers
 * can decide their own trimming rules.
 */

/**
 * Normalize legacy frontmatter keys for forward-compat.
 * Maps the old `domain-app` bucket → new `domain` bucket (UC-15-04 rename).
 * Empty arrays are preserved as-is; unknown extra keys are dropped silently.
 *
 * Pre-IF-15-01 user data still has `"domain-app": [...]` in their notes.md —
 * this preprocess shim makes the Zod schema accept it without throwing.
 */
function normalizeLegacyBuckets(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const obj = input as Record<string, unknown>;
  if (Array.isArray(obj['domain-app'])) {
    const legacy = obj['domain-app'];
    if (!Array.isArray(obj.domain) || (obj.domain as unknown[]).length === 0) {
      obj.domain = legacy;
    }
    delete obj['domain-app'];
  }
  return obj
}

/**
 * Normalize legacy `dimension: 'domain-app'` inside llmSuggestedTags entries.
 * Each LLM-suggested tag carries a `dimension` enum field; pre-IF-15-01 data
 * has `'domain-app'`. This shim maps each entry's dimension inline.
 */
function normalizeLegacySuggestionDims(arr: unknown): unknown {
  if (!Array.isArray(arr)) return arr;
  return arr.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const obj = entry as Record<string, unknown>;
    if (obj.dimension === 'domain-app') obj.dimension = 'domain';
    return obj;
  });
}

const TagBucketsSchema = z.preprocess(
  normalizeLegacyBuckets,
  z.object({
    shape: z.array(z.string()).default([]),
    modality: z.array(z.string()).default([]),
    task: z.array(z.string()).default([]),
    domain: z.array(z.string()).default([]),
    industry: z.array(z.string()).default([]),
  }),
);

const LlmSuggestedTagSchema = z.object({
  slug: z.string(),
  dimension: z.enum(['shape', 'modality', 'task', 'domain', 'industry']) satisfies z.ZodType<Dimension>,
  confidence: z.number(),
  rationale: z.string(),
});

export type TagBuckets = z.infer<typeof TagBucketsSchema>;

export const ReviewStatus = z.enum(['new', 'reading', 'digested', 'archived', 'to-try']);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

export const Priority = z.enum(['P0', 'P1', 'P2']);
export type Priority = z.infer<typeof Priority>;

export const Confidence = z.enum(['low', 'medium', 'high']);
export type Confidence = z.infer<typeof Confidence>;

export const NotesSchema = z.object({
  // User-owned (and LLM-suggested for the `tags` set) tags.
  tags: TagBucketsSchema.default({ shape: [], modality: [], task: [], domain: [], industry: [] }),
  // LLM-suggested tags — kept separately so the user can see Claude's full
  // pick even after cherry-picking a subset into `tags`.
  llmSuggestedTags: z
    .preprocess(normalizeLegacySuggestionDims, z.array(LlmSuggestedTagSchema).optional()),
  llmNeedsReview: z.boolean().optional(),

  // User-set lifecycle fields.
  reviewStatus: ReviewStatus.default('new'),
  priority: Priority.default('P2'),
  confidence: Confidence.default('low'),
  personalRating: z.number().int().min(1).max(5).nullable().default(null),

  // User-curated cross-references.
  relatedRepos: z.array(z.string()).default([]),
  references: z
    .array(
      z.object({
        label: z.string(),
        url: z.string().url(),
      }),
    )
    .default([]),
});

export type RepoNotes = z.infer<typeof NotesSchema>;

/** Compute whether a `notes.md` would be empty given its frontmatter + body.
 *  Used by `writeRepoNotes` to decide between writing a real file and
 *  `rm`-ing the existing one. */
export function isNotesEmpty(notes: RepoNotes, body: string): boolean {
  const tagsEmpty = Object.values(notes.tags).every((arr) => arr.length === 0);
  const llmEmpty =
    (notes.llmSuggestedTags == null || notes.llmSuggestedTags.length === 0) &&
    notes.llmNeedsReview !== true;
  const ratingEmpty = notes.personalRating == null;
  const refsEmpty = notes.relatedRepos.length === 0 && notes.references.length === 0;
  const statusDefault = notes.reviewStatus === 'new';
  const priorityDefault = notes.priority === 'P2';
  const confidenceDefault = notes.confidence === 'low';
  const bodyEmpty = body.trim().length === 0;
  return (
    tagsEmpty &&
    llmEmpty &&
    ratingEmpty &&
    refsEmpty &&
    statusDefault &&
    priorityDefault &&
    confidenceDefault &&
    bodyEmpty
  );
}
