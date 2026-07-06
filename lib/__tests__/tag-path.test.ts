import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { tmpdir } from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { setRoot, getUserRoot } from "../path";
import { tagAbsolutePath, tagLegacyFlatAbsolutePath, tagRelativePath } from "../path";
import type { Dimension } from "../tag-types";

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T4 — path helpers (pure)                                              */
/* ────────────────────────────────────────────────────────────────────────── */

describe("tagRelativePath", () => {
  it("returns tags/<dim>/<slug>.md for a flat slug", () => {
    expect(tagRelativePath("shape", "lib")).toBe(path.join("tags", "shape", "lib.md"));
  });

  it("expands path-style slugs into nested directories", () => {
    expect(tagRelativePath("shape", "lib/cli")).toBe(path.join("tags", "shape", "lib", "cli.md"));
    expect(tagRelativePath("shape", "lib/cli/parser")).toBe(
      path.join("tags", "shape", "lib", "cli", "parser.md"),
    );
  });

  it("rejects empty / whitespace / leading-trailing slashes", () => {
    expect(() => tagRelativePath("shape", "")).toThrow();
    expect(() => tagRelativePath("shape", "lib/")).toThrow();
    expect(() => tagRelativePath("shape", "/lib")).toThrow();
  });

  it("rejects consecutive slashes / `.` / `..` segments", () => {
    expect(() => tagRelativePath("shape", "lib//cli")).toThrow();
    expect(() => tagRelativePath("shape", "..")).toThrow();
    expect(() => tagRelativePath("shape", "lib/..")).toThrow();
  });

  it("rejects non-ASCII / uppercase / special chars", () => {
    expect(() => tagRelativePath("shape", "Library")).toThrow();
    expect(() => tagRelativePath("shape", "lib cli")).toThrow();
    expect(() => tagRelativePath("shape", "库")).toThrow();
  });
});

describe("tagAbsolutePath", () => {
  let root: string;

  beforeEach(() => {
    root = path.join(
      tmpdir(),
      `tag-path-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    );
    setRoot(root);
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("returns the user-root-relative path for a flat slug", () => {
    const abs = tagAbsolutePath("shape", "lib");
    expect(abs).toBe(path.join(getUserRoot(), "tags", "shape", "lib.md"));
  });

  it("returns the user-root-relative path for a path-style slug", () => {
    expect(tagAbsolutePath("shape", "foo/bar")).toBe(
      path.join(getUserRoot(), "tags", "shape", "foo", "bar.md"),
    );
    expect(tagAbsolutePath("shape", "a/b/c/d")).toBe(
      path.join(getUserRoot(), "tags", "shape", "a", "b", "c", "d.md"),
    );
  });

  it("works for every dimension", () => {
    const dims: Dimension[] = ["shape", "modality", "task", "domain-app"];
    for (const dim of dims) {
      expect(tagAbsolutePath(dim, "lib/cli")).toBe(
        path.join(getUserRoot(), "tags", dim, "lib", "cli.md"),
      );
    }
  });
});

describe("tagLegacyFlatAbsolutePath", () => {
  let root: string;

  beforeEach(() => {
    root = path.join(
      tmpdir(),
      `tag-legacy-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    );
    setRoot(root);
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("for a flat slug, the legacy path equals the new path", () => {
    expect(tagLegacyFlatAbsolutePath("shape", "lib")).toBe(tagAbsolutePath("shape", "lib"));
  });

  it("for a path-style slug, the legacy path uses only the last segment", () => {
    // Pre-M11-T4 the on-disk filename was the last path segment; the new
    // layout spreads it across nested directories.
    expect(tagLegacyFlatAbsolutePath("shape", "lib/cli")).toBe(
      path.join(getUserRoot(), "tags", "shape", "cli.md"),
    );
    expect(tagLegacyFlatAbsolutePath("shape", "a/b/c/d")).toBe(
      path.join(getUserRoot(), "tags", "shape", "d.md"),
    );
  });
});
