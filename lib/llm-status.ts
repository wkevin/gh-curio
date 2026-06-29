/**
 * Client-safe check for whether the LLM is configured. This module has NO
 * Node.js imports so it can be bundled into the client without dragging in
 * `node:fs` (which would break the browser build).
 *
 * Detection: we set `NEXT_PUBLIC_LLM_ENABLED=true` in `.env` whenever the
 * server has `ANTHROPIC_API_KEY`. The server sets it via next.config.mjs.
 * Fallback: if the var is undefined, we optimistically assume "enabled" —
 * the API call will fail gracefully with a clear error if not.
 */
export function isLlmEnabled(): boolean {
  // When this module is imported in a client component, only NEXT_PUBLIC_*
  // env vars are inlined. If the server didn't set NEXT_PUBLIC_LLM_ENABLED,
  // we treat the LLM as disabled to avoid showing a "Generate" button that
  // would 500 on click.
  if (process.env.NEXT_PUBLIC_LLM_ENABLED === 'true') return true;
  if (process.env.NEXT_PUBLIC_LLM_ENABLED === 'false') return false;
  // Default: disabled. The server-side addRepoAction gracefully handles missing
  // key by returning `skipped: true`.
  return false;
}
