/**
 * IF-01-03 — thin pass-through over `node:fs/promises` so the atomic-write
 * test (and any future fs-touching test) can swap the underlying
 * `rename` for a stub that simulates `EXDEV` without the rest of the
 * Node fs object having to be rebuilt. Node's built-in fs module
 * exports are non-configurable, which blocks `vi.spyOn` from working
 * on the real module — so we centralise the fs ops behind this tiny
 * indirection and mock THIS file instead.
 *
 * Production code should import the named bindings (not the namespace)
 * so test mocks can replace individual ops without touching the rest.
 */
import {
  mkdir,
  writeFile,
  rename,
  copyFile,
  unlink,
} from 'node:fs/promises';

export { mkdir, writeFile, rename, copyFile, unlink };