// @vitest-environment jsdom

/**
 * UC-16-01 优化升级 — `FixBucketsPanel` (cross-dim tag-fix integrity).
 *
 * Two-step flow: 预览 (dry-run) → 应用 (apply). Verifies:
 *  - Preview button calls action with `{ apply: false }` and renders moves
 *  - Apply button is disabled until a preview shows non-zero changes
 *  - Apply button calls action with `{ apply: true }` after preview
 *  - The move list shows per-repo / per-slug entries
 *  - After successful apply, the success message is shown
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, screen } from '@testing-library/react';

const fixActionMock = vi.fn();
vi.mock('@/server/actions/repos', () => ({
  fixMisbucketedTagsAction: (input: unknown) => fixActionMock(input),
}));

import { FixBucketsPanel } from '../fix-buckets-panel';

const dryRunResult = {
  scanned: 3,
  filesAffected: 2,
  totalMoves: 3,
  totalOrphans: 1,
  files: [
    {
      slug: 'owner/repo-a',
      moves: 2,
      orphans: 1,
      moveDetails: [
        { slug: 'd-ai/01-agent', fromDim: 'shape', toDim: 'domain' },
        { slug: 't-ai/02-rag', fromDim: 'domain', toDim: 'task' },
      ],
      orphanDetails: [{ slug: 'ghost-tag', dim: 'shape' }],
    },
    {
      slug: 'owner/repo-b',
      moves: 1,
      orphans: 0,
      moveDetails: [{ slug: 'm-multimodal', fromDim: 'shape', toDim: 'modality' }],
      orphanDetails: [],
    },
  ],
  applied: false,
};

const noChangesResult = {
  scanned: 5,
  filesAffected: 0,
  totalMoves: 0,
  totalOrphans: 0,
  files: [],
  applied: false,
};

const applyResult = { ...dryRunResult, applied: true };

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe('FixBucketsPanel', () => {
  it('renders the section heading and the two action buttons', () => {
    act(() => {
      render(<FixBucketsPanel />);
    });
    expect(screen.getByText('跨维度 tag bucket 修复')).toBeTruthy();
    expect(screen.getByText('预览')).toBeTruthy();
    expect(screen.getByText('应用')).toBeTruthy();
  });

  it('应用 button is disabled before any preview', () => {
    act(() => {
      render(<FixBucketsPanel />);
    });
    const applyBtn = screen.getByText('应用') as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(true);
  });

  it('clicking 预览 calls the action with apply: false and renders moves', async () => {
    fixActionMock.mockResolvedValueOnce(dryRunResult);
    act(() => {
      render(<FixBucketsPanel />);
    });
    await act(async () => {
      fireEvent.click(screen.getByText('预览'));
    });
    expect(fixActionMock).toHaveBeenCalledTimes(1);
    expect(fixActionMock).toHaveBeenCalledWith({ apply: false });
    // Per-repo move detail is rendered. (We can't assert on the per-slug
    // text directly because the panel's intro paragraph ALSO mentions
    // `d-ai/01-agent` as an example — use the per-repo line which is
    // uniquely generated.)
    expect(screen.getByText('owner/repo-a')).toBeTruthy();
    expect(screen.getByText('owner/repo-b')).toBeTruthy();
    // Move count summary line.
    expect(screen.getByText(/2 搬移, 1 orphan 保留/)).toBeTruthy();
    expect(screen.getByText(/1 搬移/)).toBeTruthy();
    // Apply button is now enabled.
    expect((screen.getByText('应用') as HTMLButtonElement).disabled).toBe(false);
    // Preview banner.
    expect(screen.getByText(/仅预览,未写盘/)).toBeTruthy();
  });

  it('clicking 应用 calls action with apply: true and shows success message', async () => {
    fixActionMock
      .mockResolvedValueOnce(dryRunResult) // first call: preview
      .mockResolvedValueOnce(applyResult); // second call: apply
    act(() => {
      render(<FixBucketsPanel />);
    });
    // Step 1: preview
    await act(async () => {
      fireEvent.click(screen.getByText('预览'));
    });
    // Step 2: apply
    await act(async () => {
      fireEvent.click(screen.getByText('应用'));
    });
    expect(fixActionMock).toHaveBeenCalledTimes(2);
    expect(fixActionMock.mock.calls[1]?.[0]).toEqual({ apply: true });
    expect(screen.getByText(/已写入 2 个 repo/)).toBeTruthy();
  });

  it('shows 「无需修复」 message when preview finds no mis-bucketed tags', async () => {
    fixActionMock.mockResolvedValueOnce(noChangesResult);
    act(() => {
      render(<FixBucketsPanel />);
    });
    await act(async () => {
      fireEvent.click(screen.getByText('预览'));
    });
    expect(screen.getByText(/所有 tag 都在正确的 bucket 里/)).toBeTruthy();
    // Apply stays disabled because filesAffected = 0.
    expect((screen.getByText('应用') as HTMLButtonElement).disabled).toBe(true);
  });

  it('captures server-side errors and renders them inline', async () => {
    fixActionMock.mockRejectedValueOnce(new Error('canEditRepoTags: 权限被拒'));
    act(() => {
      render(<FixBucketsPanel />);
    });
    await act(async () => {
      fireEvent.click(screen.getByText('预览'));
    });
    expect(screen.getByRole('alert').textContent).toContain('canEditRepoTags');
  });

  it('caps the per-repo list at 20 entries with a 「…还有 N 个」 tail', async () => {
    const big = {
      scanned: 25,
      filesAffected: 25,
      totalMoves: 25,
      totalOrphans: 0,
      files: Array.from({ length: 25 }, (_, i) => ({
        slug: `owner/repo-${i}`,
        moves: 1,
        orphans: 0,
        moveDetails: [{ slug: `s-${i}`, fromDim: 'shape' as const, toDim: 'domain' as const }],
        orphanDetails: [],
      })),
      applied: false,
    };
    fixActionMock.mockResolvedValueOnce(big);
    act(() => {
      render(<FixBucketsPanel />);
    });
    await act(async () => {
      fireEvent.click(screen.getByText('预览'));
    });
    // First 20 are shown.
    expect(screen.getByText('owner/repo-0')).toBeTruthy();
    expect(screen.getByText('owner/repo-19')).toBeTruthy();
    // 21+ are summarized.
    expect(screen.getByText(/还有 5 个 repo 略/)).toBeTruthy();
    // But never the 21st.
    expect(screen.queryByText('owner/repo-20')).toBeNull();
  });
});
