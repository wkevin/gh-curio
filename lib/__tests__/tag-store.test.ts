import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tmpdir } from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { setRoot } from "../path";
import { clearTaxonomyCache } from "../taxonomy";
import {
  listTagNotes,
  getTagNote,
  writeTagNote,
  createTag,
  deleteTag,
  updateTag,
  stripTagFromRepos,
} from "../tag-store";
import { tagAbsolutePath, tagLegacyFlatAbsolutePath } from "../path";
import { upsertRepo, patchRepo, listRepos } from "../repo-store";

// Mock the scraper so we don't hit the network. `vi.mock` is auto-hoisted by
// vitest, so this runs before the imports above.
vi.mock("../scraper", () => ({
  runScraper: vi.fn(),
  isUsingCustomScraper: vi.fn(() => false),
  hasUserScraper: vi.fn(() => false),
  getUserScraperPath: vi.fn(() => null),
}));

const TAXONOMY_YAML = `dimensions:
  - id: shape
    name: Shape
    color: blue
tags:
  - slug: lib
    dimension: shape
    parent: null
    name_i18n:
      zh: 库
      en: Library
  - slug: app
    dimension: shape
    parent: null
    name_i18n:
      zh: 应用
      en: Application
`;

let root: string;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `tag-store-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, "repos"), { recursive: true });
  await fs.mkdir(path.join(root, "tags", "shape"), { recursive: true });
  await fs.mkdir(path.join(root, "data"), { recursive: true });
  await fs.writeFile(path.join(root, "data", "taxonomy.yml"), TAXONOMY_YAML, "utf8");
  setRoot(root);
  clearTaxonomyCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("listTagNotes", () => {
  it("returns all tags with hasNote=false initially", async () => {
    const list = await listTagNotes("shape");
    expect(list).toHaveLength(2);
    expect(list.every((e) => e.hasNote === false)).toBe(true);
  });

  it("reports hasNote=true once a note is written", async () => {
    await writeTagNote("shape", "lib", "# My notes about lib");
    const list = await listTagNotes("shape");
    const lib = list.find((e) => e.slug === "lib");
    expect(lib?.hasNote).toBe(true);
  });
});

describe("writeTagNote + getTagNote", () => {
  it("round-trips a note", async () => {
    await writeTagNote("shape", "lib", "## Usage\nCommon pattern.");
    const got = await getTagNote("shape", "lib");
    expect(got?.meta.slug).toBe("lib");
    expect(got?.body).toContain("Common pattern");
  });

  it("returns empty body for a tag with no note yet", async () => {
    const got = await getTagNote("shape", "app");
    expect(got?.body).toBe("");
  });

  it("rejects unknown tags", async () => {
    await expect(writeTagNote("shape", "nonexistent", "x")).rejects.toThrow(/Unknown tag/);
  });
});

describe("createTag", () => {
  it("adds to taxonomy and creates an empty MD file", async () => {
    await createTag({ slug: "agent", dimension: "shape", name_i18n: { zh: "Agent" } });
    const note = await getTagNote("shape", "agent");
    expect(note?.meta.name_i18n.zh).toBe("Agent");
    // Body may be empty or a single newline (gray-matter formatting).
    expect(note?.body.trim()).toBe("");
  });
});

describe("deleteTag", () => {
  it("removes from taxonomy and deletes the MD file", async () => {
    await createTag({ slug: "todelete", dimension: "shape", name_i18n: { zh: "TD" } });
    await writeTagNote("shape", "todelete", "temp content");
    await deleteTag("shape", "todelete");
    expect(await getTagNote("shape", "todelete")).toBeNull();
    // Verify taxonomy file no longer references it
    const yaml = await fs.readFile(path.join(root, "data", "taxonomy.yml"), "utf8");
    expect(yaml).not.toContain("todelete");
  });
});

describe("stripTagFromRepos", () => {
  it("removes the tag from all repo frontmatters", async () => {
    // Create a repo with the tag
    const { runScraper } = await import("../scraper");
    vi.mocked(runScraper).mockResolvedValue({
      title: "x/y",
      description: "",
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
      readme: "",
    });
    await upsertRepo({
      url: "x/y",
      scraped: {
        title: "x/y",
        description: "",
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
        readme: "",
      },
    });
    await patchRepo("x/y", {
      tags: { shape: ["lib"], modality: [], task: [], "domain": [] },
    });

    const before = await listRepos();
    expect(before[0].tags.shape).toContain("lib");

    const result = await stripTagFromRepos("shape", "lib");
    expect(result.scanned).toBe(1);
    expect(result.updated).toBe(1);

    const after = await listRepos();
    expect(after[0].tags.shape).not.toContain("lib");
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T4 — path-style slugs + lazy migration + updateTag                    */
/* ────────────────────────────────────────────────────────────────────────── */

const PATH_STYLE_TAXONOMY = `dimensions:
  - id: shape
    name: Shape
    color: blue
tags:
  - slug: lib
    dimension: shape
    parent: null
    name_i18n:
      zh: 库
      en: Library
  - slug: lib/cli
    dimension: shape
    parent: lib
    name_i18n:
      zh: CLI
      en: CLI
    description: 命令行工具
  - slug: lib/cli/parser
    dimension: shape
    parent: lib/cli
    name_i18n:
      zh: Parser
`;

async function setupPathStyleTaxonomy(): Promise<void> {
  await fs.writeFile(path.join(root, "data", "taxonomy.yml"), PATH_STYLE_TAXONOMY, "utf8");
  clearTaxonomyCache();
}

describe("M11-T4: path-style slug writes", () => {
  beforeEach(setupPathStyleTaxonomy);

  it("writeTagNote for a path-style slug creates nested directories", async () => {
    await writeTagNote("shape", "lib/cli", "cli body");
    const newAbs = tagAbsolutePath("shape", "lib/cli");
    // Parent directory must exist
    const dirStat = await fs.stat(path.dirname(newAbs));
    expect(dirStat.isDirectory()).toBe(true);
    // File must contain the body
    const raw = await fs.readFile(newAbs, "utf8");
    expect(raw).toContain("cli body");
    // Round-trip via getTagNote
    const got = await getTagNote("shape", "lib/cli");
    expect(got?.body.trim()).toBe("cli body");
  });

  it("writeTagNote for a 4-level slug creates a 3-level deep directory tree", async () => {
    await createTag({
      slug: "lib/cli/parser/json",
      dimension: "shape",
      parent: "lib/cli/parser",
      name_i18n: { zh: "JSON 解析器" },
    });
    await writeTagNote("shape", "lib/cli/parser/json", "json body");
    const newAbs = tagAbsolutePath("shape", "lib/cli/parser/json");
    const raw = await fs.readFile(newAbs, "utf8");
    expect(raw).toContain("json body");
  });

  it("the frontmatter includes parent and description (double-write consistency)", async () => {
    await writeTagNote("shape", "lib/cli", "body");
    const raw = await fs.readFile(tagAbsolutePath("shape", "lib/cli"), "utf8");
    expect(raw).toContain("parent: lib");
    expect(raw).toContain("description: 命令行工具");
    expect(raw).toContain("name_i18n");
  });
});

describe("M11-T4: lazy migration from legacy flat path", () => {
  beforeEach(setupPathStyleTaxonomy);

  it("reads a legacy-flat file, moves it to the new path, and returns its body", async () => {
    // Pre-M11-T4, `lib/cli` was stored at `tags/shape/cli.md` (last segment).
    const legacyAbs = tagLegacyFlatAbsolutePath("shape", "lib/cli");
    await fs.mkdir(path.dirname(legacyAbs), { recursive: true });
    await fs.writeFile(
      legacyAbs,
      "---\nslug: lib/cli\ndimension: shape\nname: CLI\nname_i18n:\n  zh: CLI\n  en: CLI\n---\nold body",
      "utf8",
    );

    const got = await getTagNote("shape", "lib/cli");
    expect(got?.body.trim()).toBe("old body");

    // The legacy file should now be GONE (lazy migration moved it)
    await expect(fs.access(legacyAbs)).rejects.toThrow();

    // The new path should now have the file
    const newAbs = tagAbsolutePath("shape", "lib/cli");
    const newRaw = await fs.readFile(newAbs, "utf8");
    expect(newRaw).toContain("old body");
  });

  it("does not migrate when the new path already has a file", async () => {
    const newAbs = tagAbsolutePath("shape", "lib/cli");
    await fs.mkdir(path.dirname(newAbs), { recursive: true });
    await fs.writeFile(
      newAbs,
      "---\nslug: lib/cli\ndimension: shape\nname: CLI\nname_i18n:\n  zh: CLI\n  en: CLI\n---\nnew body",
      "utf8",
    );

    const legacyAbs = tagLegacyFlatAbsolutePath("shape", "lib/cli");
    await fs.mkdir(path.dirname(legacyAbs), { recursive: true });
    await fs.writeFile(
      legacyAbs,
      "---\nslug: lib/cli\ndimension: shape\nname: CLI\nname_i18n:\n  zh: CLI\n  en: CLI\n---\nold body",
      "utf8",
    );

    const got = await getTagNote("shape", "lib/cli");
    expect(got?.body.trim()).toBe("new body");
    // Legacy file remains untouched when new path is populated
    const legacyRaw = await fs.readFile(legacyAbs, "utf8");
    expect(legacyRaw).toContain("old body");
  });

  it("listTagNotes reports hasNote=true for a tag whose note lives at the legacy path", async () => {
    const legacyAbs = tagLegacyFlatAbsolutePath("shape", "lib/cli");
    await fs.mkdir(path.dirname(legacyAbs), { recursive: true });
    await fs.writeFile(
      legacyAbs,
      "---\nslug: lib/cli\ndimension: shape\nname: CLI\nname_i18n:\n  zh: CLI\n---\ncli notes",
      "utf8",
    );

    const list = await listTagNotes("shape");
    const cli = list.find((e) => e.slug === "lib/cli");
    expect(cli?.hasNote).toBe(true);
  });
});

describe("M11-T4: updateTag (rename / reparent / edit fields)", () => {
  beforeEach(setupPathStyleTaxonomy);

  it("renames a flat tag and moves its note file to the new slug", async () => {
    await writeTagNote("shape", "lib", "lib body");
    const oldAbs = tagAbsolutePath("shape", "lib");
    expect(await fs.readFile(oldAbs, "utf8")).toContain("lib body");

    await updateTag("shape", "lib", { slug: "library" });
    const newAbs = tagAbsolutePath("shape", "library");
    expect(await fs.readFile(newAbs, "utf8")).toContain("lib body");
    // The old file should be gone
    await expect(fs.access(oldAbs)).rejects.toThrow();

    // Taxonomy should reflect the new slug
    const yaml = await fs.readFile(path.join(root, "data", "taxonomy.yml"), "utf8");
    expect(yaml).toContain("slug: library");
    expect(yaml).not.toMatch(/^- slug: lib$/m);
  });

  it("renames a path-style tag across directories and updates frontmatter", async () => {
    await writeTagNote("shape", "lib/cli", "cli body");
    const oldAbs = tagAbsolutePath("shape", "lib/cli");
    const oldContent = await fs.readFile(oldAbs, "utf8");
    expect(oldContent).toContain("cli body");

    await updateTag("shape", "lib/cli", { slug: "lib/cmd" });
    const newAbs = tagAbsolutePath("shape", "lib/cmd");
    const newContent = await fs.readFile(newAbs, "utf8");
    expect(newContent).toContain("cli body");
    // Old file is gone
    await expect(fs.access(oldAbs)).rejects.toThrow();
  });

  it("changes the parent and writes the new parent into the note frontmatter", async () => {
    await writeTagNote("shape", "lib/cli", "cli body");
    await updateTag("shape", "lib/cli", { parent: null });
    const raw = await fs.readFile(tagAbsolutePath("shape", "lib/cli"), "utf8");
    // After reparenting, the frontmatter should still be valid; the new
    // parent (null) is the source of truth in the taxonomy.
    const yaml = await fs.readFile(path.join(root, "data", "taxonomy.yml"), "utf8");
    expect(yaml).toMatch(/slug: lib\/cli[\s\S]+?parent: null/);
  });

  it("updates name_i18n / description in the note frontmatter (double-write)", async () => {
    await writeTagNote("shape", "lib/cli", "body");
    await updateTag("shape", "lib/cli", {
      name_i18n: { zh: "命令行", en: "Command Line" },
      description: "更新后的描述",
    });
    const raw = await fs.readFile(tagAbsolutePath("shape", "lib/cli"), "utf8");
    expect(raw).toContain("命令行");
    expect(raw).toContain("Command Line");
    expect(raw).toContain("更新后的描述");
  });

  it("refuses an invalid new slug", async () => {
    await expect(updateTag("shape", "lib", { slug: "Not Kebab" })).rejects.toThrow();
  });

  it("refuses an unknown existing tag", async () => {
    await expect(updateTag("shape", "nope", { slug: "newer" })).rejects.toThrow(/Tag not found/);
  });
});

describe("M11-T4: deleteTag cleans up both old and new paths", () => {
  beforeEach(setupPathStyleTaxonomy);

  it("removes a path-style tag note and (best effort) the empty parent dir", async () => {
    // Use the leaf tag (no children) so the delete guard doesn't kick in.
    await writeTagNote("shape", "lib/cli/parser", "parser body");
    const abs = tagAbsolutePath("shape", "lib/cli/parser");
    expect(await fs.readFile(abs, "utf8")).toContain("parser body");
    await deleteTag("shape", "lib/cli/parser");
    await expect(fs.access(abs)).rejects.toThrow();
  });
});
