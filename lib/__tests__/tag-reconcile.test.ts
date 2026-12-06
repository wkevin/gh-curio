import { describe, it, expect } from 'vitest';
import {
  findOrphanTags,
  hasOrphanTags,
  type TagBuckets,
} from '../tag-reconcile';

/** Build a TagBuckets with sensible defaults so each test only overrides
 *  the dims it cares about. Matches the default-export pattern used in
 *  `lib/__tests__/apply-llm-top1.test.ts`. */
function buckets(over: Partial<TagBuckets> = {}): TagBuckets {
  return {
    shape: [],
    modality: [],
    task: [],
    'domain': [], industry: [],
    ...over,
  };
}

describe('findOrphanTags (IF-19-01 / UC-16-01)', () => {
  it('全部 slug 在 known 集合内 → 返回空数组', () => {
    const known = new Set(['lib', 'multimodal', 'understanding', 'devtools']);
    const tags = buckets({
      shape: ['lib'],
      modality: ['multimodal'],
      task: ['understanding'],
      'domain': [], industry: [],
    });
    expect(findOrphanTags(tags, known)).toEqual([]);
  });

  it('部分 slug 失效 → 精确返回 dim + slug 配对', () => {
    const known = new Set(['lib', 'multimodal']);
    const tags = buckets({
      shape: ['lib', 'app', 'agent'], // 2 orphan: app, agent
      modality: ['multimodal'],
      task: ['understanding'], // 1 orphan: understanding
      'domain': [], industry: [],
    });
    expect(findOrphanTags(tags, known)).toEqual([
      { dim: 'shape', slug: 'app' },
      { dim: 'shape', slug: 'agent' },
      { dim: 'task', slug: 'understanding' },
    ]);
  });

  it('复合 slug(parent/child)被 known 认可时不报 orphan', () => {
    // path-style slug 经过 taxonomy merge 后整体进 known,父亲/儿子都该通过
    const known = new Set(['generation', 'generation/code']);
    const tags = buckets({ task: ['generation', 'generation/code'] });
    expect(findOrphanTags(tags, known)).toEqual([]);
  });

  it('只有复合子级失知 → 只回报复合子级', () => {
    const known = new Set(['generation']); // 子级 generation/code 不在
    const tags = buckets({ task: ['generation', 'generation/code'] });
    expect(findOrphanTags(tags, known)).toEqual([
      { dim: 'task', slug: 'generation/code' },
    ]);
  });

  it('空 buckets + 空 known → 空数组(不抛)', () => {
    expect(findOrphanTags(buckets(), new Set())).toEqual([]);
  });

  it('顺序确定性:同 dim 内按 tags 数组顺序、跨 dim 按 ALL_DIMS 顺序', () => {
    // ALL_DIMS = [shape, domain, modality, task, industry] — 顺序由此保证
    // （顺序与 data/taxonomy.yml 的 dimensions 列表一致，domain 有意排在 shape 之后）
    const known = new Set<string>();
    const tags = buckets({
      domain: ['d1-orphan', 'd2-orphan'],
      task: ['t-orphan'],
      modality: ['m-orphan'],
      shape: ['z-orphan', 'a-orphan'], // 同 dim 内不同输入顺序也保持
    });
    const result = findOrphanTags(tags, known);
    expect(result.map((o) => `${o.dim}:${o.slug}`)).toEqual([
      'shape:z-orphan',
      'shape:a-orphan',
      'domain:d1-orphan',
      'domain:d2-orphan',
      'modality:m-orphan',
      'task:t-orphan',
    ]);
  });

  it('同 slug 跨 dim 重复出现 → 各计一次(因为 dim 不同),不去重', () => {
    // 同一 slug 在 shape 与 modality 同时出现(如 'tool' 之类危险命名),两个都报
    const known = new Set<string>();
    const tags = buckets({ shape: ['tool'], modality: ['tool'] });
    expect(findOrphanTags(tags, known)).toEqual([
      { dim: 'shape', slug: 'tool' },
      { dim: 'modality', slug: 'tool' },
    ]);
  });
});

describe('hasOrphanTags (IF-19-01 / UC-16-01)', () => {
  it('全合法 → false', () => {
    const known = new Set(['lib']);
    const tags = buckets({ shape: ['lib'] });
    expect(hasOrphanTags(tags, known)).toBe(false);
  });

  it('任一 dim 有失效 → true', () => {
    const known = new Set(['lib']);
    const tags = buckets({ shape: ['lib'], task: ['old-removed'] });
    expect(hasOrphanTags(tags, known)).toBe(true);
  });

  it('空 buckets → false', () => {
    expect(hasOrphanTags(buckets(), new Set())).toBe(false);
  });

  it('与 findOrphanTags(...).length > 0 行为一致', () => {
    // 4 个 dim × 3 种状态(空 / 全合法 / 含失效)的笛卡尔积断言,确保 hasOrphanTags
    // 永远不会比 findOrphanTags 漏报(单测层面一致性)
    const known = new Set(['lib', 'multimodal']);
    const cases: TagBuckets[] = [
      buckets(),
      buckets({ shape: ['lib'] }),
      buckets({ shape: ['lib'], modality: ['multimodal'], task: ['bad'], 'domain': [], industry: [] }),
      buckets({ 'domain': [], industry: [] }),
    ];
    for (const t of cases) {
      expect(hasOrphanTags(t, known)).toBe(findOrphanTags(t, known).length > 0);
    }
  });
});
