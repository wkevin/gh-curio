/**
 * Auto-discovery for LLM config from the user's existing files:
 *
 * 1. `~/.claude/settings.json` — Claude Code's user config. The `env` block
 *    holds ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN, HTTPS_PROXY, etc.
 *    On module load we merge those values into `process.env` so the rest of
 *    the app (Anthropic SDK options, proxy dispatcher) picks them up.
 *
 * 2. `~/.codex/config.toml` — Codex CLI's user config. The `[model_providers.<name>]`
 *    sections declare OpenAI-compatible endpoints (`base_url` + `env_key`).
 *    `getCodexProvider(name?)` resolves a named provider (or the first one)
 *    so the OpenAI SDK can use a custom base URL + the API key from the
 *    provider's `env_key`.
 *
 * File values take precedence over shell / .env values — the user said
 * "support reading these two files directly", so the files are authoritative.
 *
 * If a file doesn't exist or fails to parse, we silently fall through to
 * whatever is in `process.env` (i.e. .env or shell). No throw.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// ───────────────────────────────────────────────────────────────────────────
//  Types — we only model the fields we read
// ───────────────────────────────────────────────────────────────────────────

export interface ClaudeSettings {
  /** The `env` block from settings.json. Each entry is exported as-is into
   *  process.env on first load (file wins over shell). */
  env?: Record<string, string>;
  // Other top-level keys (`permissions`, `enabledPlugins`, ...) are ignored.
  [k: string]: unknown;
}

export interface CodexProviderConfig {
  name: string;
  base_url: string;
  /** 'responses' for OpenAI Responses API, 'chat' (or absent) for Chat
   *  Completions. We only use Chat Completions today; 'responses' providers
   *  are still resolvable but the caller should know their SDK is different. */
  wire_api: string;
  /** Name of the env var that holds the API key. */
  env_key?: string;
}

export interface CodexConfig {
  model_providers?: Record<string, CodexProviderConfig>;
  // Other top-level keys (`model`, `default_model`, ...) are ignored.
  [k: string]: unknown;
}

// ───────────────────────────────────────────────────────────────────────────
//  Cache + loaders (sync, cached for the process lifetime)
// ───────────────────────────────────────────────────────────────────────────

let _claude: ClaudeSettings | null | undefined = undefined;
let _codex: CodexConfig | null | undefined = undefined;

function settingsPath(): string {
  return join(homedir(), '.claude', 'settings.json');
}

function codexConfigPath(): string {
  return join(homedir(), '.codex', 'config.toml');
}

/** Minimal TOML parser for the only shape we read: `[model_providers.<name>]`
 *  with scalar `name = "..."` / `base_url = "..."` / `wire_api = "..."` /
 *  `env_key = "..."` lines. Anything else (multi-line arrays, nested
 *  tables, etc.) is ignored — Codex's config has nothing more. */
function parseCodexToml(text: string): CodexConfig {
  const out: CodexConfig = {};
  let currentKey: string | null = null;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const section = line.match(/^\[([^\]]+)\]$/);
    if (section) {
      const path = section[1].trim().split('.');
      if (path[0] === 'model_providers' && path[1]) {
        if (!out.model_providers) out.model_providers = {};
        if (!out.model_providers[path[1]]) {
          out.model_providers[path[1]] = { name: '', base_url: '', wire_api: '' };
        }
        currentKey = path[1];
      } else {
        currentKey = null; // unknown section
      }
      continue;
    }
    const eq = line.indexOf('=');
    if (eq <= 0 || !currentKey) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    const provider = out.model_providers?.[currentKey];
    if (!provider) continue;
    if (key === 'name') provider.name = value;
    else if (key === 'base_url') provider.base_url = value;
    else if (key === 'wire_api') provider.wire_api = value;
    else if (key === 'env_key') provider.env_key = value;
  }
  return out;
}

export function loadClaudeSettings(): ClaudeSettings | null {
  if (_claude !== undefined) return _claude;
  try {
    const p = settingsPath();
    if (!existsSync(p)) {
      _claude = null;
      return null;
    }
    _claude = JSON.parse(readFileSync(p, 'utf-8')) as ClaudeSettings;
    return _claude;
  } catch {
    _claude = null;
    return null;
  }
}

export function loadCodexConfig(): CodexConfig | null {
  if (_codex !== undefined) return _codex;
  try {
    const p = codexConfigPath();
    if (!existsSync(p)) {
      _codex = null;
      return null;
    }
    _codex = parseCodexToml(readFileSync(p, 'utf-8'));
    return _codex;
  } catch {
    _codex = null;
    return null;
  }
}

// ───────────────────────────────────────────────────────────────────────────
//  Module-level auto-merge: ~/.claude/settings.json env → process.env
// ───────────────────────────────────────────────────────────────────────────
//
// This runs once when the module is first imported. After that, every
// downstream reader of process.env (Anthropic SDK options, proxy dispatcher,
// etc.) sees the file's values. File wins over shell — this matches the
// intent of "support reading these two files directly".

const _claudeForMerge = loadClaudeSettings();
if (_claudeForMerge?.env) {
  for (const [k, v] of Object.entries(_claudeForMerge.env)) {
    if (v !== undefined && v !== null && v !== '') {
      process.env[k] = v;
    }
  }
}

// ───────────────────────────────────────────────────────────────────────────
//  Codex provider resolution
// ───────────────────────────────────────────────────────────────────────────

/** Get a named provider, or the first one if `name` is omitted.
 *  Returns null if no config file, no providers, or (when `name` is given)
 *  the requested name doesn't exist — never silently falls back to the
 *  first provider when an explicit name was asked for. */
export function getCodexProvider(name?: string): CodexProviderConfig | null {
  const cfg = loadCodexConfig();
  const providers = cfg?.model_providers;
  if (!providers || Object.keys(providers).length === 0) return null;
  if (name !== undefined) return providers[name] ?? null;
  const firstKey = Object.keys(providers)[0];
  return firstKey ? providers[firstKey] : null;
}

/** Resolve the API key for a codex provider: looks up `process.env[env_key]`. */
export function getCodexProviderKey(provider: CodexProviderConfig): string | null {
  if (!provider.env_key) return null;
  const v = process.env[provider.env_key];
  return v && v.length > 0 ? v : null;
}

/** List all configured provider names (for error messages). */
export function listCodexProviders(): string[] {
  const cfg = loadCodexConfig();
  return cfg?.model_providers ? Object.keys(cfg.model_providers) : [];
}

/** For tests: clear the cached config so subsequent reads re-parse. */
export function _resetLlmConfigCache(): void {
  _claude = undefined;
  _codex = undefined;
}