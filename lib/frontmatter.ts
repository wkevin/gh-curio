import { z } from "zod";
import matter from "gray-matter";
import fs from "node:fs/promises";
import path from "node:path";
import * as fsOps from "./fs-ops";

/**
 * Legacy single-MD frontmatter schema + serializer.
 *
 * M11-T1 split the per-repo data into three files (`info.json` /
 * `notes.md` / `readme.md`). The new storage code lives in
 * `lib/info-schema.ts` and `lib/notes-schema.ts`; this file remains the
 * canonical home for:
 *
 * - **`TagFrontmatterSchema` + `parseTagMd` + `serializeTagMd`** — used
 *   by `lib/tag-store.ts` (per-tag note MDs), which are still
 *   single-file.
 * - **`atomicWrite` + `readFileOrNull`** — the tmp+rename writer and
 *   ENOENT-tolerant reader used by every other store. Kept here so
 *   `lib/repo-store.ts`, `lib/tag-store.ts`, and `lib/cache.ts` can all
 *   import the same primitives without crossing module boundaries.
 *
 * The old `RepoFrontmatterSchema` + `parseRepoMd` + `serializeRepoMd`
 * API is re-exported as a thin shim over the new schemas. **All new
 * code should prefer the new modules** (`info-schema.ts` /
 * `notes-schema.ts`); the shim exists so external scripts (CLI tools,
 * the export route, the cache layer) don't have to be rewritten in one
 * shot.
 */

const TagBucketsSchema = z.object({
  shape: z.array(z.string()).default([]),
  modality: z.array(z.string()).default([]),
  task: z.array(z.string()).default([]),
  domain: z.array(z.string()).default([]),
  industry: z.array(z.string()).default([]),
});

export type TagBuckets = z.infer<typeof TagBucketsSchema>;

/**
 * UC-15-02 — modality 复合 slug + multimodal 规则验证(纯函数,可在客户端/服务端共用)
 *
 * 规则:
 * 1. **multimodal ≥ 2 单模态**: `multimodal` 必须搭配至少 2 个其他单模态
 *    (vision / image / text / audio / video);单独打 `multimodal` 不合法。
 * 2. **复合 slug 独立**: `text/code` 和 `text/chat` 是"X 类型的 Y"复合语义,
 *    **不是** `text` 的子级;与 `text` 可同时打但需注意:
 *    - 打 `text/code` 表明是 code LLM (Codex 类)
 *    - 打 `text/chat` 表明是 chat LLM (ChatGPT 类)
 *    - `text` 表示通用文本,不与复合 slug 互斥(可同时打,如 GPT 既 chat 又 plain text)
 *
 * 失败时返回错误信息数组;成功返回空数组。
 */
export function validateModalityConstraints(slugs: readonly string[]): string[] {
  const errors: string[] = [];
  const hasMultimodal = slugs.includes('multimodal');
  if (hasMultimodal) {
    const SINGLE_MODALITIES = new Set(['vision', 'image', 'text', 'audio', 'video']);
    const singleCount = slugs.filter((s) => SINGLE_MODALITIES.has(s)).length;
    if (singleCount < 2) {
      errors.push(
        `modality "multimodal" requires ≥ 2 single modalities (vision/image/text/audio/video); got ${singleCount}`,
      );
    }
  }
  // 复合 slug 是独立 enum,无需额外校验(打 text/code 不需要同时打 text)
  return errors
}

/**
 * UC-15-03 — task 父子关系 + 父子互斥校验
 *
 * 规则:
 * 1. **父子互斥**: 打子级就不打父级(避免冗余)。
 *    例: 打 `generation/code` 时不应同时打 `generation`。
 * 2. **path-style 子级必须有路径前缀**: task 子级用 path-style slug
 *    (如 `generation/code`, `ocr/scene-text`),父级必须在同 dim 的 tags 列表里存在。
 *
 * @param slugs  task 维度下的所有 slug
 * @param knownSlugs  全部 task 维度已知 slug(用于校验 path-style 父级存在)
 */
export function validateTaskParentChild(
  slugs: readonly string[],
  knownSlugs: ReadonlySet<string>,
): string[] {
  const errors: string[] = [];
  const slugSet = new Set(slugs);
  for (const slug of slugs) {
    if (!slug.includes('/')) continue; // 顶层 slug,跳过
    const parent = slug.split('/').slice(0, -1).join('/');
    // 规则 1: 父子互斥
    if (slugSet.has(parent)) {
      errors.push(
        `task "${slug}" and its parent "${parent}" are mutually exclusive; pick ONE level only (UC-15-03 打子不打父)`,
      );
    }
    // 规则 2: 父级 slug 必须存在
    if (!knownSlugs.has(parent)) {
      errors.push(`task "${slug}" has unknown parent "${parent}" in known taxonomy`);
    }
  }
  return errors
}

/**
 * UC-15-04 — domain 2 级层次校验(大类 + 小类,path-style slug)
 *
 * 规则:
 * 1. **小类必须有有效大类**: 小类 slug `finance/trading` 的父 `finance` 必须在
 *    同 dim 的已知 slug 列表里。
 * 2. **大类不能有路径前缀**: 大类 (`parent: null`) 不应包含 `/`。
 *    path-style 大类(如 `finance/banking`)违反 2 级层次语义。
 * 3. **父子互斥**: 打小类 `finance/trading` 时不应同时打大类 `finance`。
 *    用户描述 "business is finance trading" → 打 `finance/trading` 即可。
 *
 * @param slugs  domain 维度下的所有 slug
 * @param knownSlugs  全部 domain 维度已知 slug(用于校验父级存在)
 */
export function validateDomainHierarchy(
  slugs: readonly string[],
  knownSlugs: ReadonlySet<string>,
): string[] {
  const errors: string[] = [];
  const slugSet = new Set(slugs);
  for (const slug of slugs) {
    if (!slug.includes('/')) continue; // 大类 slug,跳过小类校验
    const parent = slug.split('/').slice(0, -1).join('/');
    // 规则 3: 父子互斥
    if (slugSet.has(parent)) {
      errors.push(
        `domain "${slug}" and its parent "${parent}" are mutually exclusive; pick ONE level only (UC-15-04 打小类不打大类)`,
      );
    }
    // 规则 1: 父级必须存在
    if (!knownSlugs.has(parent)) {
      errors.push(`domain "${slug}" has unknown parent "${parent}" in known taxonomy`);
    }
  }
  return errors
}

export const ReviewStatus = z.enum(["new", "reading", "digested", "archived", "to-try"]);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

export const Priority = z.enum(["P0", "P1", "P2"]);
export type Priority = z.infer<typeof Priority>;

export const Confidence = z.enum(["low", "medium", "high"]);
export type Confidence = z.infer<typeof Confidence>;

/* ────────────────────────────────────────────────────────────────────────── */
/*  Legacy `RepoFrontmatter` shim (used by export, cache, CLI batch tools)    */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * The legacy `RepoFrontmatter` shape — the union of `info.json` +
 * `notes.md` frontmatter from the new M11-T1 layout. Kept as a shim
 * because:
 *
 * - `lib/export.ts` writes a CSV/JSON dump of every repo, and the
 *   row shape is still a flat object.
 * - `lib/cache.ts` reads the frontmatter to make the "7-day TTL
 *   no-refetch" decision.
 * - `scripts/batch-retag.ts` reads + writes per-repo frontmatter.
 *
 * New code should NOT import this type. Use `RepoInfo` from
 * `lib/info-schema.ts` and `RepoNotes` from `lib/notes-schema.ts`
 * instead — those are the real owners of the data.
 */
export const RepoFrontmatterSchema = z.object({
  // Identifiers
  slug: z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'slug must be "owner/name"'),
  url: z.string().url(),
  title: z.string().min(1),
  description: z.string().default(""),

  // GitHub-sourced (refresh will overwrite)
  stars: z.number().int().nonnegative().default(0),
  forks: z.number().int().nonnegative().default(0),
  watchers: z.number().int().nonnegative().default(0),
  openIssues: z.number().int().nonnegative().default(0),
  defaultBranch: z.string().default("main"),
  language: z.string().nullable().default(null),
  languages: z.record(z.number()).default({}),
  license: z.string().nullable().default(null),
  createdAt: z.string().default(""),
  pushedAt: z.string().default(""),
  fetchedAt: z.string().default(""),
  sizeKB: z.number().int().nonnegative().default(0),
  // GitHub-sourced LLM inputs — persisted so TTL cache hits don't lose them.
  // Old MD files (created before this field existed) parse cleanly because
  // both have defaults.
  topics: z.array(z.string()).default([]),
  readme: z.string().default(""),

  // User-owned
  tags: TagBucketsSchema.default({ shape: [], modality: [], task: [], domain: [], industry: [] }),
  reviewStatus: ReviewStatus.default("new"),
  priority: Priority.default("P2"),
  confidence: Confidence.default("low"),
  personalRating: z.number().int().min(1).max(5).nullable().default(null),
  relatedRepos: z.array(z.string()).default([]),
  references: z
    .array(
      z.object({
        label: z.string(),
        url: z.string().url(),
      }),
    )
    .default([]),

  // LLM bookkeeping
  llmNeedsReview: z.boolean().optional(),
  llmSuggestedTags: z
    .array(
      z.object({
        slug: z.string(),
        dimension: z.enum(["shape", "modality", "task", "domain", "industry"]),
        confidence: z.number(),
        rationale: z.string(),
      }),
    )
    .optional(),
});

export type RepoFrontmatter = z.infer<typeof RepoFrontmatterSchema>;

/** Strict subset of fields sourced from GitHub — these are safe to overwrite.
 *  Note: `topics` and `readme` are GitHub-sourced too, but they're LLM inputs
 *  rather than display fields, so we keep them in this list but exclude them
 *  from `RepoSummary` (the table list view). They live on `RepoDoc`. */
export const GitHubSourcedKeys = [
  "stars",
  "forks",
  "watchers",
  "openIssues",
  "defaultBranch",
  "language",
  "languages",
  "license",
  "createdAt",
  "pushedAt",
  "fetchedAt",
  "sizeKB",
  "topics",
  "readme",
] as const;

export type GitHubSourcedKey = (typeof GitHubSourcedKeys)[number];

/* ────────────────────────────────────────────────────────────────────────── */
/*  Parse / serialize                                                         */
/* ────────────────────────────────────────────────────────────────────────── */

export class FrontmatterParseError extends Error {
  constructor(
    public path: string,
    public issues: z.ZodIssue[],
  ) {
    super(`Invalid frontmatter in ${path}: ${issues.map((i) => i.message).join("; ")}`);
    this.name = "FrontmatterParseError";
  }
}

export type ParseResult<T> =
  { ok: true; data: T; content: string } | { ok: false; error: FrontmatterParseError };

/** Parse a raw MD file and validate frontmatter with Zod. */
export function parseRepoMd(raw: string, sourcePath: string): ParseResult<RepoFrontmatter> {
  const parsed = matter(raw);
  const result = RepoFrontmatterSchema.safeParse(parsed.data);
  if (!result.success) {
    return { ok: false, error: new FrontmatterParseError(sourcePath, result.error.issues) };
  }
  return { ok: true, data: result.data, content: parsed.content };
}

/** Parse with throw-on-error semantics. */
export function parseRepoMdOrThrow(
  raw: string,
  sourcePath: string,
): {
  data: RepoFrontmatter;
  content: string;
} {
  const r = parseRepoMd(raw, sourcePath);
  if (!r.ok) throw r.error;
  return { data: r.data, content: r.content };
}

/** Serialize frontmatter + body back to MD. Strips `undefined` values which
 *  YAML cannot represent (they would otherwise throw at write time). */
export function serializeRepoMd(data: RepoFrontmatter, content: string): string {
  return matter.stringify(content, stripUndefined(data));
}

/** Recursively remove keys whose value is `undefined`. Preserves `null`. */
function stripUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) return obj.map(stripUndefined) as unknown as T;
  if (obj !== null && typeof obj === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as unknown as T;
  }
  return obj;
}

/** Minimal tag-file frontmatter (just identification; the body holds the note).
 *
 * IF-15-01 polish 步 3 (2026-07): `name` is now optional. The canonical
 * display-name field is `name_i18n`; the legacy `name: string` shim is
 * kept optional purely for **soft migration** of older MD files that
 * still carry it. The store layer no longer writes `name` (single
 * source of truth). UI code reads `displayTagName(tag, locale)` from
 * the in-memory `Tag`, not from this frontmatter.
 *
 * M11-T4 (double-write): `parent` and `description` are mirrored here so
 * a tag note MD can be read in isolation (e.g. `getTagNote` returns
 * the body without hitting `taxonomy.yml`). The store layer regenerates
 * the frontmatter from the taxonomy on every write, so the tag note
 * stays consistent with the source of truth.
 */
export const TagFrontmatterSchema = z.object({
  slug: z.string(),
  dimension: z.enum(["shape", "modality", "task", "domain", "industry"]),
  /** @deprecated soft-migration only. Use `name_i18n` instead. */
  name: z.string().optional(),
  name_i18n: z
    .object({
      zh: z.string().optional(),
      en: z.string().optional(),
    })
    .catchall(z.string())
    .optional(),
  description: z.string().optional(),
});

export type TagFrontmatter = z.infer<typeof TagFrontmatterSchema>;

/** Parse the frontmatter of a tag MD file. */
export function parseTagMd(raw: string, sourcePath: string): ParseResult<TagFrontmatter> {
  const parsed = matter(raw);
  const result = TagFrontmatterSchema.safeParse(parsed.data);
  if (!result.success) {
    return { ok: false, error: new FrontmatterParseError(sourcePath, result.error.issues) };
  }
  return { ok: true, data: result.data, content: parsed.content };
}

/** Serialize tag MD. Strips `undefined` values which YAML cannot represent
 *  (they would otherwise throw at write time). Mirrors the same defensive
 *  behavior as `serializeRepoMd`. */
export function serializeTagMd(data: TagFrontmatter, content: string): string {
  return matter.stringify(content, stripUndefined(data));
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Atomic file writes                                                        */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Write content to `absPath` atomically: write to `<absPath>.tmp` first, then rename.
 * Cleans up the temp file on failure. Creates parent directories as needed.
 *
 * IF-01-03 — cross-filesystem fallback. `rename(2)` returns `EXDEV` when tmp
 * and target sit on different filesystems (bind mount, external drive,
 * docker volume boundary). The fallback path copies the temp content into
 * place and unlinks the temp file — NOT atomic, but the alternative is a
 * hard failure on otherwise-supported configurations. Proactive mount
 * detection via `statfs` would be heavier than catching the single error
 * code, so we react.
 *
 * Imports the fs ops through `lib/fs-ops` rather than `node:fs/promises`
 * directly so tests can stub `rename` (Node's built-in exports are
 * non-configurable, which blocks `vi.spyOn`).
 */
export async function atomicWrite(absPath: string, content: string): Promise<void> {
  await fsOps.mkdir(path.dirname(absPath), { recursive: true });
  const tmp = `${absPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fsOps.writeFile(tmp, content, "utf8");
    try {
      await fsOps.rename(tmp, absPath);
    } catch (renameErr) {
      if (!isExdev(renameErr)) throw renameErr;
      // Cross-fs: copy + delete. Order matters — copy first so a partial
      // failure leaves the previous target intact, then unlink the temp.
      await fsOps.copyFile(tmp, absPath);
      await fsOps.unlink(tmp);
    }
  } catch (err) {
    // Best-effort cleanup of the temp file
    try {
      await fsOps.unlink(tmp);
    } catch {
      /* ignore */
    }
    throw err;
  }
}

function isExdev(err: unknown): boolean {
  return (
    !!err &&
    typeof err === 'object' &&
    'code' in err &&
    (err as { code?: string }).code === 'EXDEV'
  );
}

/** Read a file safely. Returns null if the file does not exist. */
export async function readFileOrNull(absPath: string): Promise<string | null> {
  try {
    return await fs.readFile(absPath, "utf8");
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: string }).code === "ENOENT"
    ) {
      return null;
    }
    throw err;
  }
}
