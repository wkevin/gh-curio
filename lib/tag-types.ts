/**
 * Pure type/constants module — no Node-only imports, so it's safe to import
 * from client components without dragging `node:fs` / `node:path` into the
 * browser bundle.
 */

export type Dimension = "shape" | "modality" | "task" | "domain" | "industry";

export const ALL_DIMS: readonly Dimension[] = [
  "shape",
  "domain",
  "modality",
  "task",
  "industry",
] as const;

export function isDimension(d: string): d is Dimension {
  return (ALL_DIMS as readonly string[]).includes(d);
}
