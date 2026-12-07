import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tmpdir } from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { setRoot } from "../../lib/path";
import { clearTaxonomyCache } from "../../lib/taxonomy";
import { rebucketTags, parseArgs, main, type TagBuckets } from "../fix-misbucketed-tags";
import type { RepoSummary } from "../../lib/repo-store";

/* ────────────────────────────────────────────────────────────────────────── */
/*  Pure: rebucketTags                                                         */
/* ────────────────────────────────────────────────────────────────────────── */

const SLUG_TO_DIM: ReadonlyMap<string, import("../../lib/tag-types").Dimension> = new Map([
  ["s-ai/01-agent", "shape"],
  ["d-ai/01-agent", "domain"],
  ["m-multimodal", "modality"],
  ["t-ai/02-rag", "task"],
  ["i-finance/banking", "industry"],
]);

describe("rebucketTags", () => {
  it("moves a tag from a wrong bucket to its canonical bucket", () => {
    const result = rebucketTags(
      { shape: ["d-ai/01-agent"], modality: [], task: [], domain: [], industry: [] },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([{ slug: "d-ai/01-agent", fromDim: "shape", toDim: "domain" }]);
    expect(result.next).toEqual({
      shape: [],
      modality: [],
      task: [],
      domain: ["d-ai/01-agent"],
      industry: [],
    });
    expect(result.orphans).toEqual([]);
  });

  it("leaves a correctly-bucketed tag alone", () => {
    const result = rebucketTags(
      { shape: ["s-ai/01-agent"], modality: [], task: [], domain: [], industry: [] },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([]);
    expect(result.orphans).toEqual([]);
    expect(result.next.shape).toEqual(["s-ai/01-agent"]);
  });

  it("preserves orphan tags in their current bucket", () => {
    const result = rebucketTags(
      { shape: ["ghost-tag"], modality: [], task: [], domain: [], industry: [] },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([]);
    expect(result.orphans).toEqual([{ slug: "ghost-tag", dim: "shape" }]);
    expect(result.next.shape).toEqual(["ghost-tag"]);
  });

  it("dedupes the same slug across two buckets into the canonical bucket", () => {
    const result = rebucketTags(
      {
        shape: ["d-ai/01-agent"],
        modality: [],
        task: [],
        domain: ["d-ai/01-agent"],
        industry: [],
      },
      SLUG_TO_DIM,
    );
    expect(result.next.domain).toEqual(["d-ai/01-agent"]);
    expect(result.next.shape).toEqual([]);
    expect(result.moves).toHaveLength(1);
    expect(result.moves[0]).toEqual({
      slug: "d-ai/01-agent",
      fromDim: "shape",
      toDim: "domain",
    });
  });

  it("handles multiple dimensions in a single pass", () => {
    const result = rebucketTags(
      {
        shape: ["m-multimodal"],
        modality: [],
        task: [],
        domain: ["s-ai/01-agent"],
        industry: [],
      },
      SLUG_TO_DIM,
    );
    expect(result.moves).toHaveLength(2);
    expect(result.next).toEqual({
      shape: ["s-ai/01-agent"],
      modality: ["m-multimodal"],
      task: [],
      domain: [],
      industry: [],
    });
  });

  it("covers all five dimensions including industry", () => {
    const result = rebucketTags(
      {
        shape: ["i-finance/banking"],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([
      { slug: "i-finance/banking", fromDim: "shape", toDim: "industry" },
    ]);
    expect(result.next.industry).toEqual(["i-finance/banking"]);
    expect(result.next.shape).toEqual([]);
  });

  it("preserves the original in-bucket order across a move", () => {
    const result = rebucketTags(
      {
        shape: ["s-ai/01-agent", "d-ai/01-agent", "s-ai/02-skill"],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      },
      SLUG_TO_DIM,
    );
    expect(result.next.shape).toEqual(["s-ai/01-agent", "s-ai/02-skill"]);
    expect(result.next.domain).toEqual(["d-ai/01-agent"]);
  });

  it("returns empty moves / orphans when nothing is wrong", () => {
    const result = rebucketTags(
      {
        shape: ["s-ai/01-agent"],
        modality: ["m-multimodal"],
        task: ["t-ai/02-rag"],
        domain: ["d-ai/01-agent"],
        industry: ["i-finance/banking"],
      },
      SLUG_TO_DIM,
    );
    expect(result.moves).toEqual([]);
    expect(result.orphans).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Pure: parseArgs                                                            */
/* ────────────────────────────────────────────────────────────────────────── */

describe("parseArgs", () => {
  it("defaults to dry-run", () => {
    expect(parseArgs([])).toEqual({ apply: false });
  });

  it("parses --apply", () => {
    expect(parseArgs(["--apply"])).toEqual({ apply: true });
  });

  it("parses --user-dir with space-separated value", () => {
    expect(parseArgs(["--user-dir", "/tmp/foo"])).toEqual({
      apply: false,
      userDir: "/tmp/foo",
    });
  });

  it("parses --user-dir with equals form", () => {
    expect(parseArgs(["--user-dir=/tmp/bar"])).toEqual({
      apply: false,
      userDir: "/tmp/bar",
    });
  });

  it("parses --apply combined with --user-dir", () => {
    expect(parseArgs(["--apply", "--user-dir=/tmp/baz"])).toEqual({
      apply: true,
      userDir: "/tmp/baz",
    });
  });

  it("throws on unknown flag", () => {
    expect(() => parseArgs(["--wat"])).toThrow(/Unknown argument/);
  });

  it("throws when --user-dir has no following value", () => {
    expect(() => parseArgs(["--user-dir"])).toThrow(/requires a path/);
  });

  it("throws when --user-dir= has empty value", () => {
    expect(() => parseArgs(["--user-dir="])).toThrow(/requires a path/);
  });

  it("exits on --help", () => {
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    parseArgs(["--help"]);
    expect(exitSpy).toHaveBeenCalledWith(0);
    expect(logSpy).toHaveBeenCalled();
    exitSpy.mockRestore();
    logSpy.mockRestore();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Integration: main() against a real tmpdir                                  */
/* ────────────────────────────────────────────────────────────────────────── */

const TAXONOMY_YAML = `dimensions:
  - id: shape
    name_i18n:
      zh: 形态
      en: Shape
  - id: modality
    name_i18n:
      zh: 模态
      en: Modality
  - id: task
    name_i18n:
      zh: 任务
      en: Task
  - id: domain
    name_i18n:
      zh: 应用领域
      en: Domain
  - id: industry
    name_i18n:
      zh: 行业
      en: Industry
tags:
  - slug: s-ai
    dimension: shape
    name_i18n:
      zh: AI 形态
  - slug: s-ai/01-agent
    dimension: shape
    name_i18n:
      zh: 智能体形态
  - slug: s-ai/02-skill
    dimension: shape
    name_i18n:
      zh: 技能形态
  - slug: d-ai
    dimension: domain
    name_i18n:
      zh: AI 应用
  - slug: d-ai/01-agent
    dimension: domain
    name_i18n:
      zh: 智能体应用
  - slug: m-multimodal
    dimension: modality
    name_i18n:
      zh: 多模态
`;

let root: string;

function makeRepo(slug: string): RepoSummary {
  return {
    slug,
    title: slug,
    description: "",
    stars: 0,
    language: null,
    tags: { shape: [], modality: [], task: [], domain: [], industry: [] },
    reviewStatus: "new",
    priority: "P2",
    confidence: "low",
    fetchedAt: "",
    createdAt: "",
  };
}

async function writeRepoNotes(slug: string, tags: TagBuckets, body: string = ""): Promise<string> {
  const matter = (await import("gray-matter")).default;
  const fm = `---\ntags:\n  shape: [${tags.shape.join(", ")}]\n  modality: [${tags.modality.join(", ")}]\n  task: [${tags.task.join(", ")}]\n  domain: [${tags.domain.join(", ")}]\n  industry: [${tags.industry.join(", ")}]\n---\n${body}`;
  const parsed = matter(fm);
  const filePath = path.join(root, "repos", slug.replace("/", "__"), "notes.md");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  // gray-matter's stringify is a static method on the matter import,
  // not on the parsed result. Re-serialize so YAML formatting matches
  // what the production code emits.
  const serialized = matter.stringify(parsed.content, parsed.data);
  await fs.writeFile(filePath, serialized);
  return filePath;
}

async function readNotesFrontmatter(slug: string): Promise<TagBuckets> {
  const matter = (await import("gray-matter")).default;
  const filePath = path.join(root, "repos", slug.replace("/", "__"), "notes.md");
  const raw = await fs.readFile(filePath, "utf-8");
  const parsed = matter(raw);
  const t = parsed.data.tags ?? {};
  return {
    shape: t.shape ?? [],
    modality: t.modality ?? [],
    task: t.task ?? [],
    domain: t.domain ?? [],
    industry: t.industry ?? [],
  };
}

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `fix-misbucket-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, "data"), { recursive: true });
  await fs.mkdir(path.join(root, "repos"), { recursive: true });
  await fs.writeFile(path.join(root, "data", "taxonomy.yml"), TAXONOMY_YAML, "utf8");
  setRoot(root);
  clearTaxonomyCache();
});

afterEach(async () => {
  clearTaxonomyCache();
  await fs.rm(root, { recursive: true, force: true });
  // Leave `CURIO_USER_DIR` alone: `vitest.setup.ts` points it at a
  // throwaway dir for the whole file, and clearing it here would re-expose
  // `~/.gh-curio` to any later lazy module load.
});

describe("main (integration)", () => {
  it("dry-run reports moves but does not write", async () => {
    await writeRepoNotes("owner/mis-bucketed", {
      shape: ["d-ai/01-agent", "s-ai/02-skill"],
      modality: [],
      task: [],
      domain: [],
      industry: [],
    });
    await writeRepoNotes("owner/clean", {
      shape: ["s-ai/01-agent"],
      modality: [],
      task: [],
      domain: [],
      industry: [],
    });

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const result = await main(
      { apply: false },
      { listRepos: async () => [makeRepo("owner/mis-bucketed"), makeRepo("owner/clean")] },
    );
    logSpy.mockRestore();

    expect(result.filesChanged).toBe(1);
    expect(result.totalMoves).toBe(1);

    const fm = await readNotesFrontmatter("owner/mis-bucketed");
    expect(fm.shape).toEqual(["d-ai/01-agent", "s-ai/02-skill"]); // unchanged
  });

  it("--apply rewrites the frontmatter in place", async () => {
    await writeRepoNotes("owner/fixme", {
      shape: ["d-ai/01-agent", "s-ai/02-skill"],
      modality: [],
      task: [],
      domain: [],
      industry: [],
    });

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const result = await main(
      { apply: true },
      { listRepos: async () => [makeRepo("owner/fixme")] },
    );
    logSpy.mockRestore();

    expect(result.totalMoves).toBe(1);
    const fm = await readNotesFrontmatter("owner/fixme");
    expect(fm.shape).toEqual(["s-ai/02-skill"]);
    expect(fm.domain).toEqual(["d-ai/01-agent"]);
  });

  it("is idempotent — second run produces zero moves", async () => {
    await writeRepoNotes("owner/idem", {
      shape: ["d-ai/01-agent"],
      modality: [],
      task: [],
      domain: [],
      industry: [],
    });
    const repos = async () => [makeRepo("owner/idem")];

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    await main({ apply: true }, { listRepos: repos });
    const second = await main({ apply: true }, { listRepos: repos });
    logSpy.mockRestore();

    expect(second.totalMoves).toBe(0);
    expect(second.filesChanged).toBe(0);

    const fm = await readNotesFrontmatter("owner/idem");
    expect(fm.shape).toEqual([]);
    expect(fm.domain).toEqual(["d-ai/01-agent"]);
  });

  it("preserves orphan tags in their current bucket, applying nothing for them", async () => {
    await writeRepoNotes("owner/orphan", {
      shape: ["ghost-tag"],
      modality: [],
      task: [],
      domain: [],
      industry: [],
    });

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await main(
      { apply: true },
      { listRepos: async () => [makeRepo("owner/orphan")] },
    );
    logSpy.mockRestore();
    warnSpy.mockRestore();

    expect(result.totalMoves).toBe(0);
    expect(result.totalOrphans).toBe(1);
    const fm = await readNotesFrontmatter("owner/orphan");
    expect(fm.shape).toEqual(["ghost-tag"]); // preserved
  });

  it("skips repos whose notes.md does not exist", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const result = await main(
      { apply: true },
      { listRepos: async () => [makeRepo("owner/missing")] },
    );
    logSpy.mockRestore();
    expect(result.filesChanged).toBe(0);
  });

  it("preserves the body section of notes.md unchanged", async () => {
    const body = "## Notes\n\nA rich note body that should not be touched.\n";
    await writeRepoNotes(
      "owner/with-body",
      {
        shape: ["d-ai/01-agent"],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      },
      body,
    );

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    await main({ apply: true }, { listRepos: async () => [makeRepo("owner/with-body")] });
    logSpy.mockRestore();

    const filePath = path.join(root, "repos", "owner__with-body", "notes.md");
    const raw = await fs.readFile(filePath, "utf-8");
    expect(raw).toContain(body.trim());
  });
});
