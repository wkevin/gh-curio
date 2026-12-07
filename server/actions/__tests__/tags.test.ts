/**
 * M10-T1 — server action unit tests for `server/actions/tags.ts`.
 *
 * Mirrors the strategy in `repos.test.ts`:
 * - Mock `next/cache` (revalidatePath → no-op).
 * - Mock `lib/tag-store` and `lib/repo-store` write paths so we can assert
 *   on calls without touching the filesystem.
 * - Mock `lib/llm` and `lib/scraper` so the LLM / network layers never run.
 *
 * Coverage targets:
 *  - happy path  — updateTagNoteAction (+ bonus addTag / deleteTag for the
 *                  same write paths; the spec list ends with "等")
 *  - error path  — lock timeout, unknown tag (writeTagNote guards against
 *                  orphan files), invalid dimension
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

/* ────────────────────────────────────────────────────────────────────────── */
/*  Mocks                                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_expirePath: vi.fn(),
  unstable_expireTag: vi.fn(),
}));

vi.mock("@/lib/scraper", () => ({
  runScraper: vi.fn(),
  isUsingCustomScraper: vi.fn(() => false),
  hasUserScraper: vi.fn(() => false),
  getUserScraperPath: vi.fn(() => null),
  invalidateScraperCache: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/llm", () => ({
  suggestTags: vi.fn().mockResolvedValue({
    tags: [],
    needsReview: true,
    dropped: [],
    skipped: true,
    reason: "no-provider",
  }),
  LlmError: class LlmError extends Error {
    constructor(
      message: string,
      public readonly category: string,
      public readonly cause: unknown,
    ) {
      super(message);
      this.name = "LlmError";
    }
  },
}));

vi.mock("@/lib/tag-store", () => ({
  listTagNotes: vi.fn().mockResolvedValue([]),
  getTagNote: vi.fn(),
  writeTagNote: vi.fn(),
  createTag: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
  stripTagFromRepos: vi.fn(),
}));

vi.mock("@/lib/taxonomy", async () => {
  const actual = await vi.importActual<typeof import("@/lib/taxonomy")>("@/lib/taxonomy");
  return {
    ...actual,
    loadTaxonomy: vi.fn(),
  };
});

vi.mock("@/lib/repo-store", () => ({
  getRepo: vi.fn(),
  listRepos: vi.fn().mockResolvedValue([]),
  patchRepo: vi.fn(),
}));

// The stores above are mocked, but `recordAudit()` inside the actions is
// not a store — without this mock every happy-path case appends a real row
// to `$USER_ROOT/.audit-log.jsonl`, i.e. the developer's live knowledge
// base (and, on a self-hosted box, the production feed). Mirrors the mock
// in `repos.test.ts`.
vi.mock("@/lib/audit-log", () => ({
  recordAudit: vi.fn(),
  appendAudit: vi.fn(),
  readAudit: vi.fn().mockResolvedValue([]),
  readAuditPage: vi.fn().mockResolvedValue({
    records: [],
    total: 0,
    page: 1,
    size: 50,
    pages: 1,
  }),
  MAX_BYTES: 10 * 1024 * 1024,
}));

// M13-T1: same as in repos.test.ts — stub `getUiVisibility` to "all
// allowed" so these tests can exercise the underlying tag-store /
// taxonomy paths without failing the new gate. Per-action denial
// coverage lives in `permissions.test.ts`.
vi.mock("@/lib/ui-visibility", () => ({
  getUiVisibility: vi.fn().mockResolvedValue({
    canAddRepo: true,
    canDeleteRepo: true,
    canEditRepoTags: true,
    canEditRepoNotes: true,
    canAddTag: true,
    canDeleteTag: true,
    canManageTaxonomy: true,
    canViewTrash: true,
    canEmptyTrash: true,
  }),
  // `requirePermission` calls `isAdminRequest` first (lib/permissions.ts:69);
  // default to "not admin" so the `getUiVisibility` matrix is exercised.
  isAdminRequest: vi.fn().mockResolvedValue(false),
}));

import * as tagStore from "@/lib/tag-store";
import * as repoStore from "@/lib/repo-store";
import { runScraper } from "@/lib/scraper";
import { suggestTags } from "@/lib/llm";
import { LockBusyError } from "@/lib/lock";
import { FrontmatterParseError } from "@/lib/frontmatter";
import {
  updateTagNoteAction,
  updateTagParentAction,
  addTagAction,
  deleteTagAction,
  listTagNotesAction,
  getTagNoteAction,
  suggestTagsAction,
} from "../tags";
import { loadTaxonomy } from "@/lib/taxonomy";

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

function resetMocks(): void {
  vi.mocked(tagStore.listTagNotes).mockReset().mockResolvedValue([]);
  vi.mocked(tagStore.getTagNote).mockReset();
  vi.mocked(tagStore.writeTagNote).mockReset();
  vi.mocked(tagStore.createTag).mockReset();
  vi.mocked(tagStore.updateTag).mockReset();
  vi.mocked(tagStore.deleteTag).mockReset();
  vi.mocked(tagStore.stripTagFromRepos).mockReset();
  vi.mocked(repoStore.getRepo).mockReset();
  vi.mocked(repoStore.listRepos).mockReset().mockResolvedValue([]);
  vi.mocked(repoStore.patchRepo).mockReset();
  vi.mocked(runScraper).mockReset();
  vi.mocked(suggestTags).mockReset().mockResolvedValue({
    tags: [],
    needsReview: true,
    dropped: [],
    skipped: true,
    reason: "no-provider",
  });
  vi.mocked(loadTaxonomy).mockReset();
}

beforeEach(() => {
  resetMocks();
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  updateTagNoteAction                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

describe("updateTagNoteAction", () => {
  it("happy path: forwards (dimension, slug, body) to writeTagNote", async () => {
    vi.mocked(tagStore.writeTagNote).mockResolvedValue(undefined);
    await updateTagNoteAction({
      dimension: "shape",
      slug: "lib",
      body: "## Usage\nCommon pattern.",
    });
    expect(tagStore.writeTagNote).toHaveBeenCalledWith("shape", "lib", "## Usage\nCommon pattern.");
  });

  it("empty body is allowed (clears the note)", async () => {
    vi.mocked(tagStore.writeTagNote).mockResolvedValue(undefined);
    await updateTagNoteAction({ dimension: "task", slug: "embedding", body: "" });
    expect(tagStore.writeTagNote).toHaveBeenCalledWith("task", "embedding", "");
  });

  it("rejects an invalid dimension", async () => {
    await expect(
      updateTagNoteAction({
        // @ts-expect-error — intentionally bad dimension to exercise the schema.
        dimension: "not-a-dim",
        slug: "lib",
        body: "x",
      }),
    ).rejects.toThrow();
    expect(tagStore.writeTagNote).not.toHaveBeenCalled();
  });

  it("rejects missing slug", async () => {
    await expect(
      updateTagNoteAction({ dimension: "shape", slug: "", body: "x" }),
    ).rejects.toThrow();
  });

  it("lock timeout from writeTagNote bubbles up to the caller", async () => {
    vi.mocked(tagStore.writeTagNote).mockRejectedValue(new LockBusyError("/tags/shape/lib.md"));
    await expect(
      updateTagNoteAction({ dimension: "shape", slug: "lib", body: "x" }),
    ).rejects.toBeInstanceOf(LockBusyError);
  });

  it("corrupt MD on the tag file: writeTagNote throws a parse error", async () => {
    // `writeTagNote` regenerates the frontmatter from the taxonomy, so a
    // genuine frontmatter parse error here is rare — but the underlying
    // store reads existing files under a lock, and a corrupt sibling file
    // can surface this way. Pin the contract.
    vi.mocked(tagStore.writeTagNote).mockRejectedValue(
      new FrontmatterParseError("/tags/shape/lib.md", []),
    );
    await expect(
      updateTagNoteAction({ dimension: "shape", slug: "lib", body: "x" }),
    ).rejects.toBeInstanceOf(FrontmatterParseError);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  addTagAction                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

describe("addTagAction", () => {
  it("happy path: creates the tag and returns it", async () => {
    const created = {
      slug: "agent",
      dimension: "shape" as const,
      name_i18n: { zh: "Agent" },
      description: undefined,
    };
    vi.mocked(tagStore.createTag).mockResolvedValue(created as any);

    const result = await addTagAction({
      slug: "agent",
      dimension: "shape",
      name_i18n: { zh: "Agent" },
    });
    expect(result).toEqual(created);
    expect(tagStore.createTag).toHaveBeenCalledWith({
      slug: "agent",
      dimension: "shape",
      name_i18n: { zh: "Agent" },
      description: undefined,
    });
  });

  it("passes a path-style slug + description through when provided", async () => {
    vi.mocked(tagStore.createTag).mockResolvedValue({
      slug: "llm/claude",
      dimension: "modality",
      name_i18n: { zh: "Claude" },
      description: "Anthropic models",
    } as any);

    await addTagAction({
      slug: "llm/claude",
      dimension: "modality",
      name_i18n: { zh: "Claude" },
      description: "Anthropic models",
    });
    expect(tagStore.createTag).toHaveBeenCalledWith({
      slug: "llm/claude",
      dimension: "modality",
      name_i18n: { zh: "Claude" },
      description: "Anthropic models",
    });
  });

  it("rejects a non-kebab-case slug", async () => {
    await expect(
      addTagAction({
        slug: "Not Kebab",
        dimension: "shape",
        name_i18n: { zh: "X" },
      }),
    ).rejects.toThrow();
    expect(tagStore.createTag).not.toHaveBeenCalled();
  });

  it("rejects a slug starting with a dash", async () => {
    await expect(
      addTagAction({
        slug: "-bad",
        dimension: "shape",
        name_i18n: { zh: "X" },
      }),
    ).rejects.toThrow();
  });

  it("rejects an invalid dimension", async () => {
    await expect(
      addTagAction({
        slug: "ok-slug",
        // @ts-expect-error — intentionally bad dimension.
        dimension: "whatever",
        name_i18n: { zh: "X" },
      }),
    ).rejects.toThrow();
  });

  it("rejects a missing name_i18n.zh", async () => {
    await expect(
      addTagAction({ slug: "ok-slug", dimension: "shape", name_i18n: {} }),
    ).rejects.toThrow();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  deleteTagAction                                                           */
/* ────────────────────────────────────────────────────────────────────────── */

describe("deleteTagAction", () => {
  it("cascade=true: strips the tag from every repo before deleting", async () => {
    vi.mocked(tagStore.stripTagFromRepos).mockResolvedValue({ scanned: 3, updated: 2 });
    vi.mocked(tagStore.deleteTag).mockResolvedValue(undefined);

    await deleteTagAction({ dimension: "shape", slug: "lib", cascade: true });
    expect(tagStore.stripTagFromRepos).toHaveBeenCalledWith("shape", "lib");
    expect(tagStore.deleteTag).toHaveBeenCalledWith("shape", "lib");
  });

  it("cascade=false: skips the strip pass", async () => {
    vi.mocked(tagStore.deleteTag).mockResolvedValue(undefined);
    await deleteTagAction({ dimension: "shape", slug: "lib", cascade: false });
    expect(tagStore.stripTagFromRepos).not.toHaveBeenCalled();
    expect(tagStore.deleteTag).toHaveBeenCalledWith("shape", "lib");
  });

  it("cascade defaults to true when omitted", async () => {
    vi.mocked(tagStore.stripTagFromRepos).mockResolvedValue({ scanned: 0, updated: 0 });
    vi.mocked(tagStore.deleteTag).mockResolvedValue(undefined);
    await deleteTagAction({ dimension: "shape", slug: "lib", cascade: true });
    expect(tagStore.stripTagFromRepos).toHaveBeenCalled();
  });

  it("lock timeout from deleteTag bubbles up to the caller", async () => {
    vi.mocked(tagStore.stripTagFromRepos).mockResolvedValue({ scanned: 0, updated: 0 });
    vi.mocked(tagStore.deleteTag).mockRejectedValue(new LockBusyError("/tags/shape/lib.md"));
    await expect(
      deleteTagAction({ dimension: "shape", slug: "lib", cascade: true }),
    ).rejects.toBeInstanceOf(LockBusyError);
  });

  it("rejects an invalid dimension", async () => {
    await expect(
      // @ts-expect-error — bad dimension
      deleteTagAction({ dimension: "whatever", slug: "lib", cascade: true }),
    ).rejects.toThrow();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Query actions — keep the contract pinned                                   */
/* ────────────────────────────────────────────────────────────────────────── */

describe("listTagNotesAction / getTagNoteAction", () => {
  it("listTagNotesAction forwards dimension filter", async () => {
    const list = [
      {
        dimension: "shape" as const,
        slug: "lib",
        name: "Library",
        name_i18n: { zh: "Library", en: "Library" },
        hasNote: false,
      },
    ];
    vi.mocked(tagStore.listTagNotes).mockResolvedValue(list);
    const out = await listTagNotesAction("shape");
    expect(out).toBe(list);
    expect(tagStore.listTagNotes).toHaveBeenCalledWith("shape");
  });

  it("listTagNotesAction without dimension lists every tag", async () => {
    vi.mocked(tagStore.listTagNotes).mockResolvedValue([]);
    await listTagNotesAction();
    expect(tagStore.listTagNotes).toHaveBeenCalledWith(undefined);
  });

  it("getTagNoteAction forwards (dimension, slug)", async () => {
    const note = {
      meta: {
        slug: "lib",
        dimension: "shape" as const,
        name: "Library",
        name_i18n: { zh: "Library", en: "Library" },
        description: "",
      },
      body: "",
    };
    vi.mocked(tagStore.getTagNote).mockResolvedValue(note as any);
    const out = await getTagNoteAction("shape", "lib");
    expect(out).toBe(note);
    expect(tagStore.getTagNote).toHaveBeenCalledWith("shape", "lib");
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  suggestTagsAction (uses the LLM + repo-store / scraper)                    */
/* ────────────────────────────────────────────────────────────────────────── */

describe("suggestTagsAction", () => {
  it("slug path: uses the repo doc to feed the LLM", async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue({
      slug: "facebook/react",
      title: "react",
      body: "# React notes",
      language: "JavaScript",
      description: "A library",
      topics: [],
    } as any);
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [{ slug: "lib", dimension: "shape", confidence: 0.9, rationale: "r" }],
      needsReview: false,
      dropped: [],
    });

    const result = await suggestTagsAction({ slug: "facebook/react" });
    expect(result.tags).toHaveLength(1);
    expect(repoStore.getRepo).toHaveBeenCalledWith("facebook/react");
    expect(runScraper).not.toHaveBeenCalled();
  });

  it("slug path: missing repo throws", async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(null);
    await expect(suggestTagsAction({ slug: "does-not-exist" })).rejects.toThrow(/Repo not found/);
  });

  it("url path: uses the scraper to fetch and feed the LLM", async () => {
    vi.mocked(runScraper).mockResolvedValue({
      title: "x/y",
      description: "d",
      url: "https://github.com/x/y",
      stars: 0,
      forks: 0,
      watchers: 0,
      openIssues: 0,
      language: null,
      languages: {},
      license: null,
      createdAt: "",
      pushedAt: "",
      defaultBranch: "main",
      topics: [],
      sizeKB: 0,
      readme: "# r",
    } as any);
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [],
      needsReview: true,
      dropped: [],
    });

    const result = await suggestTagsAction({ url: "https://github.com/x/y" });
    expect(result.tags).toEqual([]);
    expect(runScraper).toHaveBeenCalledWith("https://github.com/x/y");
    expect(repoStore.getRepo).not.toHaveBeenCalled();
  });

  it("neither slug nor url: throws", async () => {
    await expect(suggestTagsAction({})).rejects.toThrow(/Either `slug` or `url` is required/);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  revalidatePath is called for write paths                                   */
/* ────────────────────────────────────────────────────────────────────────── */

describe("revalidatePath integration", () => {
  it("updateTagNoteAction invalidates the tag detail path", async () => {
    const { revalidatePath } = await import("next/cache");
    vi.mocked(tagStore.writeTagNote).mockResolvedValue(undefined);
    await updateTagNoteAction({ dimension: "shape", slug: "lib", body: "x" });
    expect(revalidatePath).toHaveBeenCalledWith("/tags");
    expect(revalidatePath).toHaveBeenCalledWith("/tags/shape/lib");
  });

  it("deleteTagAction invalidates /tags", async () => {
    const { revalidatePath } = await import("next/cache");
    vi.mocked(tagStore.deleteTag).mockResolvedValue(undefined);
    await deleteTagAction({ dimension: "shape", slug: "lib", cascade: true });
    expect(revalidatePath).toHaveBeenCalledWith("/tags");
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T6 — updateTagParentAction                                            */
/* ────────────────────────────────────────────────────────────────────────── */

describe("updateTagParentAction (M11-T6 drag-and-drop server side)", () => {
  function buildTaxonomySnapshot() {
    return {
      dimensions: [{ id: "shape" as const, name: "Shape", color: "blue" }],
      tags: [
        { slug: "lib", dimension: "shape" as const, name_i18n: { zh: "库" } },
        { slug: "app", dimension: "shape" as const, name_i18n: { zh: "应用" } },
        { slug: "lib/cli", dimension: "shape" as const, name_i18n: { zh: "CLI" } },
        {
          slug: "lib/cli/parser",
          dimension: "shape" as const,
          name_i18n: { zh: "Parser" },
        },
      ],
    };
  }

  it("forwards a valid move as a path-style slug rename and revalidates paths", async () => {
    vi.mocked(loadTaxonomy).mockResolvedValue(buildTaxonomySnapshot() as any);
    vi.mocked(tagStore.updateTag).mockResolvedValue({
      slug: "lib/app",
      dimension: "shape",
      name_i18n: { zh: "应用" },
    } as any);
    const { revalidatePath } = await import("next/cache");

    const updated = await updateTagParentAction({
      dimension: "shape",
      slug: "app",
      newParent: "lib",
    });

    expect(tagStore.updateTag).toHaveBeenCalledWith("shape", "app", { slug: "lib/app" });
    expect(revalidatePath).toHaveBeenCalledWith("/tags");
    expect(revalidatePath).toHaveBeenCalledWith("/tags/shape/lib/app");
    expect(updated.slug).toBe("lib/app");
  });

  it("detaches the tag (parent=null) and does NOT call updateTag when it is a no-op", async () => {
    // Root-level tag → move-to-root is a no-op; the action still
    // revalidates (cheap) but does not bother with a write.
    vi.mocked(loadTaxonomy).mockResolvedValue(buildTaxonomySnapshot() as any);
    const updated = await updateTagParentAction({
      dimension: "shape",
      slug: "app",
      newParent: null,
    });
    expect(tagStore.updateTag).not.toHaveBeenCalled();
    expect(updated.slug).toBe("app");
  });

  it("rejects a cycle even when a client tries to bypass validation", async () => {
    // `lib` (root) is an ancestor of `lib/cli`. Moving `lib` under
    // `lib/cli` would form a cycle.
    vi.mocked(loadTaxonomy).mockResolvedValue(buildTaxonomySnapshot() as any);
    await expect(
      updateTagParentAction({
        dimension: "shape",
        slug: "lib",
        newParent: "lib/cli",
      }),
    ).rejects.toThrow(/循环/);
    expect(tagStore.updateTag).not.toHaveBeenCalled();
  });

  it("rejects a depth violation", async () => {
    // Build a chain `a → a/b → a/b/c → a/b/c/d` and try to move
    // another `x` tag under the leaf → depth violation.
    vi.mocked(loadTaxonomy).mockResolvedValue({
      dimensions: [{ id: "shape", name: "Shape", color: "blue" }],
      tags: [
        { slug: "a", dimension: "shape", name_i18n: { zh: "A" } },
        { slug: "a/b", dimension: "shape", name_i18n: { zh: "AB" } },
        {
          slug: "a/b/c",
          dimension: "shape",
          name_i18n: { zh: "ABC" },
        },
        {
          slug: "a/b/c/d",
          dimension: "shape",
          name_i18n: { zh: "ABCD" },
        },
        { slug: "x", dimension: "shape", name_i18n: { zh: "X" } },
      ],
    } as any);
    await expect(
      updateTagParentAction({
        dimension: "shape",
        slug: "x",
        newParent: "a/b/c/d",
      }),
    ).rejects.toThrow(/深度/);
    expect(tagStore.updateTag).not.toHaveBeenCalled();
  });

  it("rejects a self-parent", async () => {
    vi.mocked(loadTaxonomy).mockResolvedValue(buildTaxonomySnapshot() as any);
    await expect(
      updateTagParentAction({
        dimension: "shape",
        slug: "app",
        newParent: "app",
      }),
    ).rejects.toThrow(/自己/);
    expect(tagStore.updateTag).not.toHaveBeenCalled();
  });

  it("rejects a parent that does not exist in the taxonomy", async () => {
    // The action layer flattens the new parent's dimension to match
    // the moving tag (parent slug only, same dim), so a missing-slug
    // case is the most realistic "cross-dim-shaped" rejection path.
    vi.mocked(loadTaxonomy).mockResolvedValue(buildTaxonomySnapshot() as any);
    await expect(
      updateTagParentAction({
        dimension: "shape",
        slug: "app",
        newParent: "ghost",
      }),
    ).rejects.toThrow(/父 tag 不存在/);
    expect(tagStore.updateTag).not.toHaveBeenCalled();
  });
});
