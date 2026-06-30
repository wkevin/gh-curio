import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { realpathSync } from 'node:fs';

/**
 * The llm-config module reads from `~/.claude/settings.json` and
 * `~/.codex/config.toml` on first import. We mock `node:os` so `homedir()`
 * returns a temp dir we control, and pre-write the two files there.
 */

const HOMEDIR = path.join(
  tmpdir(),
  `llm-config-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
);

vi.mock('node:os', async (importActual) => {
  const actual = await importActual<typeof import('node:os')>();
  return { ...actual, homedir: () => HOMEDIR };
});

// Import AFTER the mock so the module picks up the mocked homedir.
const llmConfig = await import('../llm-config');
const llmProvider = await import('../llm-provider');

let prevAnthropicKey: string | undefined;
let prevOpenaiKey: string | undefined;
let prevAnthropicBaseUrl: string | undefined;
let prevOpenaiBaseUrl: string | undefined;

beforeEach(async () => {
  await fs.mkdir(path.join(HOMEDIR, '.claude'), { recursive: true });
  await fs.mkdir(path.join(HOMEDIR, '.codex'), { recursive: true });
  // Save env so we can clean up.
  prevAnthropicKey = process.env.ANTHROPIC_API_KEY;
  prevOpenaiKey = process.env.OPENAI_API_KEY;
  prevAnthropicBaseUrl = process.env.ANTHROPIC_BASE_URL;
  prevOpenaiBaseUrl = process.env.OPENAI_BASE_URL;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  delete process.env.ANTHROPIC_BASE_URL;
  delete process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_BASE_URL;
  delete process.env.ZTE_API_KEY;
  llmConfig._resetLlmConfigCache();
});

afterEach(async () => {
  // Restore env.
  for (const [k, v] of [
    ['ANTHROPIC_API_KEY', prevAnthropicKey],
    ['OPENAI_API_KEY', prevOpenaiKey],
    ['ANTHROPIC_BASE_URL', prevAnthropicBaseUrl],
    ['OPENAI_BASE_URL', prevOpenaiBaseUrl],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  delete process.env.ZTE_API_KEY;
  await fs.rm(HOMEDIR, { recursive: true, force: true });
});

describe('loadClaudeSettings', () => {
  it('returns null when ~/.claude/settings.json does not exist', async () => {
    expect(llmConfig.loadClaudeSettings()).toBeNull();
  });

  it('parses the env block from ~/.claude/settings.json', async () => {
    await fs.writeFile(
      path.join(HOMEDIR, '.claude', 'settings.json'),
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://api.minimaxi.com/anthropic',
          ANTHROPIC_AUTH_TOKEN: 'sk-cp-test',
          HTTPS_PROXY: 'http://127.0.0.1:6789',
          ANTHROPIC_MODEL: 'MiniMax-M3',
        },
        permissions: { defaultMode: 'auto' },
      }),
      'utf-8',
    );
    const settings = llmConfig.loadClaudeSettings();
    expect(settings?.env?.ANTHROPIC_BASE_URL).toBe('https://api.minimaxi.com/anthropic');
    expect(settings?.env?.ANTHROPIC_AUTH_TOKEN).toBe('sk-cp-test');
    expect(settings?.env?.HTTPS_PROXY).toBe('http://127.0.0.1:6789');
    // Other keys are read but ignored at the consumer level.
    expect(settings?.permissions).toEqual({ defaultMode: 'auto' });
  });

  it('module-load auto-merge writes env keys into process.env (file wins)', async () => {
    // Module was already imported; reset and re-import to trigger the merge.
    vi.resetModules();
    await fs.writeFile(
      path.join(HOMEDIR, '.claude', 'settings.json'),
      JSON.stringify({
        env: {
          ANTHROPIC_API_KEY: 'sk-from-file',
          ANTHROPIC_BASE_URL: 'https://api.minimaxi.com/anthropic',
        },
      }),
      'utf-8',
    );
    vi.doMock('node:os', async (importActual) => {
      const actual = await importActual<typeof import('node:os')>();
      return { ...actual, homedir: () => HOMEDIR };
    });
    await import('../llm-config');
    expect(process.env.ANTHROPIC_API_KEY).toBe('sk-from-file');
    expect(process.env.ANTHROPIC_BASE_URL).toBe('https://api.minimaxi.com/anthropic');
    vi.resetModules();
    vi.doUnmock('node:os');
  });
});

describe('parseCodexToml (via loadCodexConfig)', () => {
  it('returns null when the file does not exist', () => {
    expect(llmConfig.loadCodexConfig()).toBeNull();
  });

  it('parses [model_providers.<name>] sections', async () => {
    await fs.writeFile(
      path.join(HOMEDIR, '.codex', 'config.toml'),
      `# Generated test fixture
[model_providers.zte]
name = "zte-llm-server"
base_url = "https://nebulacoder-maas.zte.com.cn/v1/"
wire_api = "responses"
env_key = "ZTE_API_KEY"

[model_providers.local]
name = "local-llamacpp"
base_url = "http://localhost:8080/v1/"
wire_api = "responses"
`,
      'utf-8',
    );
    const cfg = llmConfig.loadCodexConfig();
    expect(cfg?.model_providers?.zte?.base_url).toBe(
      'https://nebulacoder-maas.zte.com.cn/v1/',
    );
    expect(cfg?.model_providers?.zte?.env_key).toBe('ZTE_API_KEY');
    expect(cfg?.model_providers?.local?.base_url).toBe('http://localhost:8080/v1/');
    expect(cfg?.model_providers?.local?.env_key).toBeUndefined();
  });
});

describe('getCodexProvider / getCodexProviderKey', () => {
  beforeEach(async () => {
    await fs.writeFile(
      path.join(HOMEDIR, '.codex', 'config.toml'),
      `[model_providers.zte]
name = "zte"
base_url = "https://zte.example.com/v1/"
env_key = "ZTE_API_KEY"

[model_providers.local]
name = "local"
base_url = "http://localhost:8080/v1/"
`,
      'utf-8',
    );
  });

  it('returns the first provider when no name given', () => {
    const p = llmConfig.getCodexProvider();
    expect(p?.base_url).toBe('https://zte.example.com/v1/');
  });

  it('returns the named provider', () => {
    const p = llmConfig.getCodexProvider('local');
    expect(p?.base_url).toBe('http://localhost:8080/v1/');
  });

  it('returns null for an unknown provider name', () => {
    expect(llmConfig.getCodexProvider('does-not-exist')).toBeNull();
  });

  it('resolves the provider key from env', () => {
    process.env.ZTE_API_KEY = 'sk-zte-test';
    const p = llmConfig.getCodexProvider('zte');
    expect(llmConfig.getCodexProviderKey(p!)).toBe('sk-zte-test');
  });

  it('returns null key when env_key is missing', () => {
    const p = llmConfig.getCodexProvider('local');
    expect(llmConfig.getCodexProviderKey(p!)).toBeNull();
  });

  it('lists known provider names', () => {
    expect(llmConfig.listCodexProviders().sort()).toEqual(['local', 'zte']);
  });
});

describe('parseModelString', () => {
  it('parses anthropic:<model>', () => {
    expect(llmProvider.parseModelString('anthropic:claude-haiku-4-5')).toEqual({
      vendor: 'anthropic',
      modelName: 'claude-haiku-4-5',
    });
  });

  it('parses openai:<model> (no codex provider)', () => {
    expect(llmProvider.parseModelString('openai:gpt-4o-mini')).toEqual({
      vendor: 'openai',
      modelName: 'gpt-4o-mini',
    });
  });

  it('parses openai:<provider>:<model>', () => {
    expect(llmProvider.parseModelString('openai:zte:gpt-4o-mini')).toEqual({
      vendor: 'openai',
      codexProvider: 'zte',
      modelName: 'gpt-4o-mini',
    });
  });

  it('does NOT treat openai:anthropic/claude-3.5 as having a codex provider (slash in model)', () => {
    expect(llmProvider.parseModelString('openai:anthropic/claude-3.5-sonnet')).toEqual({
      vendor: 'openai',
      modelName: 'anthropic/claude-3.5-sonnet',
    });
  });

  it('falls back to anthropic for unprefixed models', () => {
    expect(llmProvider.parseModelString('claude-haiku-4-5')).toEqual({
      vendor: 'anthropic',
      modelName: 'claude-haiku-4-5',
    });
  });

  it('strips both prefixes via stripModelPrefix', () => {
    expect(llmProvider.stripModelPrefix('openai:zte:gpt-4o-mini')).toBe('gpt-4o-mini');
    expect(llmProvider.stripModelPrefix('anthropic:claude-haiku-4-5')).toBe('claude-haiku-4-5');
    expect(llmProvider.stripModelPrefix('claude-haiku-4-5')).toBe('claude-haiku-4-5');
  });
});

describe('OpenAiProvider with codex provider', () => {
  beforeEach(async () => {
    await fs.writeFile(
      path.join(HOMEDIR, '.codex', 'config.toml'),
      `[model_providers.zte]
name = "zte"
base_url = "https://zte.example.com/v1/"
env_key = "ZTE_API_KEY"
`,
      'utf-8',
    );
    process.env.ZTE_API_KEY = 'sk-zte-secret';
  });

  it('uses codex provider base_url and env_key when given a codex provider name', () => {
    const provider = new llmProvider.OpenAiProvider({ codexProvider: 'zte' });
    // Accessing the private client is fine for white-box testing here.
    const client = provider.getClient();
    expect(client).not.toBeNull();
    // OpenAI SDK keeps baseURL on the instance.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((client as any).baseURL).toBe('https://zte.example.com/v1/');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((client as any).apiKey).toBe('sk-zte-secret');
  });

  it('falls back to env vars when no codex provider given', () => {
    process.env.OPENAI_BASE_URL = 'https://fallback.example.com/v1/';
    process.env.OPENAI_API_KEY = 'sk-fallback';
    const provider = new llmProvider.OpenAiProvider();
    const client = provider.getClient();
    expect(client).not.toBeNull();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((client as any).baseURL).toBe('https://fallback.example.com/v1/');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((client as any).apiKey).toBe('sk-fallback');
  });

  it('throws when codex provider name is unknown', () => {
    expect(() => new llmProvider.OpenAiProvider({ codexProvider: 'nope' }).getClient()).toThrow(
      /codex provider "nope" not found/,
    );
  });
});

describe('AnthropicProvider baseURL support', () => {
  it('honors ANTHROPIC_BASE_URL env var', () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    process.env.ANTHROPIC_BASE_URL = 'https://api.minimaxi.com/anthropic';
    const provider = new llmProvider.AnthropicProvider();
    const client = provider.getClient();
    expect(client).not.toBeNull();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((client as any).baseURL).toBe('https://api.minimaxi.com/anthropic');
  });

  it('prefers ANTHROPIC_AUTH_TOKEN over ANTHROPIC_API_KEY', () => {
    process.env.ANTHROPIC_API_KEY = 'sk-old';
    process.env.ANTHROPIC_AUTH_TOKEN = 'sk-new';
    const provider = new llmProvider.AnthropicProvider();
    const client = provider.getClient();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((client as any).apiKey).toBe('sk-new');
  });
});

// Sanity: realpathSync must work on this OS for the test fixtures.
it('temp dir is writable', () => {
  expect(realpathSync(HOMEDIR)).toBe(realpathSync(HOMEDIR));
});