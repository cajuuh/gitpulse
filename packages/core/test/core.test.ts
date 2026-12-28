import { describe, expect, it } from 'bun:test';
import { NotificationEngine } from '../src/notifications/engine.js';
import { AccountMRPollCache } from '../src/notifications/poll-cache.js';
import { buildCommitGraph } from '../src/graph/layout.js';
import { GitLabProvider } from '../src/providers/gitlab.js';
import { parseRemoteUrl } from '../src/providers/types.js';
import { THEMES, getThemesByBase, resolveThemeId } from '../src/theme/index.js';
import type { CommitNode, MergeRequest } from '../src/types/index.js';

function makeMR(overrides: Partial<MergeRequest> = {}): MergeRequest {
  return {
    key: 'acc1:10:42',
    accountId: 'acc1',
    provider: 'gitlab',
    projectId: '10',
    projectName: 'team/repo',
    iid: 42,
    title: 'feat: add notifications',
    description: '',
    state: 'opened',
    draft: false,
    sourceBranch: 'features/notify',
    targetBranch: 'develop',
    webUrl: 'https://gitlab.example.com/team/repo/-/merge_requests/42',
    author: { id: '1', username: 'pedro', name: 'Pedro' },
    reviewers: [{ user: { id: '2', username: 'ana', name: 'Ana' }, decision: 'pending' }],
    approvalsCount: 0,
    approvalsRequired: 1,
    hasConflicts: false,
    unresolvedThreads: 0,
    commentCount: 0,
    pipelineStatus: 'running',
    readyToMerge: false,
    createdAt: '2026-12-27T10:00:00Z',
    updatedAt: '2026-12-27T10:00:00Z',
    ...overrides,
  };
}

describe('NotificationEngine', () => {
  it('seeds without emitting events and emits MR_APPROVED + MR_READY_TO_MERGE on transition', () => {
    const engine = new NotificationEngine();
    const initial = makeMR();
    expect(engine.diff([initial])).toHaveLength(0);

    const updated = makeMR({
      approvalsCount: 1,
      pipelineStatus: 'success',
      readyToMerge: true,
      reviewers: [{ user: { id: '2', username: 'ana', name: 'Ana' }, decision: 'approved' }],
    });

    const events = engine.diff([updated]);
    const types = events.map((e) => e.type);
    expect(types).toContain('MR_APPROVED');
    expect(types).toContain('MR_READY_TO_MERGE');
    expect(types).toContain('MR_PIPELINE_PASSED');
  });

  it('emits REVIEW_REQUESTED when current user is tagged on an existing MR', () => {
    const engine = new NotificationEngine();
    engine.seed([makeMR({ reviewers: [] })]);

    const updated = makeMR({
      reviewers: [{ user: { id: '1', username: 'pedro', name: 'Pedro' }, decision: 'pending' }],
    });
    const events = engine.diff([updated], { currentUsername: 'pedro' });
    expect(events.map((e) => e.type)).toContain('REVIEW_REQUESTED');
  });
});

describe('buildCommitGraph', () => {
  it('assigns lanes and edges for a branched merge history', () => {
    const commits: CommitNode[] = [
      { hash: 'c4', parents: ['c3', 'c2'], authorName: 'A', authorEmail: 'a@b', timestamp: 4, refs: ['HEAD -> main'], message: 'merge' },
      { hash: 'c3', parents: ['c1'], authorName: 'A', authorEmail: 'a@b', timestamp: 3, refs: [], message: 'main work' },
      { hash: 'c2', parents: ['c1'], authorName: 'B', authorEmail: 'b@b', timestamp: 2, refs: ['feat'], message: 'feat work' },
      { hash: 'c1', parents: [], authorName: 'A', authorEmail: 'a@b', timestamp: 1, refs: [], message: 'init' },
    ];

    const rows = buildCommitGraph(commits);
    expect(rows).toHaveLength(4);
    expect(rows[0].lane).toBe(0);
    expect(rows[0].edges).toHaveLength(2);
    expect(rows[1].lane).toBe(0);
    expect(rows[2].lane).toBe(1);
    expect(rows[3].lane).toBe(0);
  });
});

describe('parseRemoteUrl', () => {
  it('parses GitLab SSH and GitHub HTTPS remotes', () => {
    expect(parseRemoteUrl('git@gitlab.company.com:platform/web/app.git')).toEqual({
      host: 'gitlab.company.com',
      projectPath: 'platform/web/app',
      providerHint: 'gitlab',
    });
    expect(parseRemoteUrl('https://github.com/octocat/hello-world.git')).toEqual({
      host: 'github.com',
      projectPath: 'octocat/hello-world',
      providerHint: 'github',
    });
  });
});

describe('theme design system', () => {
  it('provides both dark and light gitmoire-inspired themes with 6+ graph lanes', () => {
    const dark = getThemesByBase('dark');
    const light = getThemesByBase('light');
    expect(dark.length).toBeGreaterThanOrEqual(5);
    expect(light.length).toBeGreaterThanOrEqual(3);
    for (const theme of THEMES) {
      expect(theme.tokens.colors.graphLanes.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('resolves system, dark, and light modes dynamically', () => {
    expect(resolveThemeId({ mode: 'system', systemIsDark: true })).toBe('dark-magic');
    expect(resolveThemeId({ mode: 'system', systemIsDark: false })).toBe('dark-magic-light');
    expect(
      resolveThemeId({
        mode: 'light',
        darkTheme: 'dark-magic-tokyo',
        lightTheme: 'dark-magic-grimoire',
        systemIsDark: true,
      }),
    ).toBe('dark-magic-grimoire');
    expect(
      resolveThemeId({
        mode: 'dark',
        darkTheme: 'dark-magic-nord',
        lightTheme: 'dark-magic-moonmilk',
        systemIsDark: false,
      }),
    ).toBe('dark-magic-nord');
  });
});

describe('GitLabProvider discussions & thread resolution', () => {
  it('fetches discussion threads with threadId/resolvable/resolved and calls PUT to resolve', async () => {
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; method: string; body?: string }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });

      if (url.endsWith('/discussions?per_page=100')) {
        return new Response(
          JSON.stringify([
            {
              id: 'disc-1',
              individual_note: false,
              notes: [
                {
                  id: 101,
                  author: { id: 7, username: 'duo-bot', name: 'GitLab Duo', bot: true },
                  body: '**Suggestion**: simplify this check.',
                  created_at: '2026-12-28T10:00:00Z',
                  system: false,
                  resolvable: true,
                  resolved: false,
                  position: { new_path: 'src/app.ts', new_line: 42 },
                },
                {
                  id: 102,
                  author: { id: 1, username: 'pedro', name: 'Pedro' },
                  body: 'Fixed in latest commit.',
                  created_at: '2026-12-28T10:05:00Z',
                  system: false,
                  resolvable: true,
                  resolved: false,
                },
              ],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ id: 'disc-1', resolved: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const provider = new GitLabProvider({
        id: 'acc-gl',
        name: 'GitLab',
        provider: 'gitlab',
        baseUrl: 'https://gitlab.example.com',
        token: 'tok-test',
      });

      const comments = await provider.listComments('10', 42);
      expect(comments).toHaveLength(2);
      expect(comments[0].threadId).toBe('disc-1');
      expect(comments[0].resolvable).toBe(true);
      expect(comments[0].resolved).toBe(false);
      expect(comments[0].isBot).toBe(true);
      expect(comments[0].filePath).toBe('src/app.ts');
      expect(comments[0].line).toBe(42);
      expect(comments[1].threadId).toBe('disc-1');

      await provider.resolveThread('10', 42, 'disc-1', true);
      expect(calls[1]).toEqual({
        url: 'https://gitlab.example.com/api/v4/projects/10/merge_requests/42/discussions/disc-1',
        method: 'PUT',
        body: JSON.stringify({ resolved: true }),
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('AccountMRPollCache', () => {
  it('preserves cached MRs on partial or total poll failures and removes closed MRs on success', () => {
    const cache = new AccountMRPollCache();
    const mr1 = makeMR({ key: 'acc1:10:1', iid: 1 });
    const mr2 = makeMR({ key: 'acc1:10:2', iid: 2 });

    // Initial successful poll
    cache.applyPollResult('acc1', { created: [mr1], assigned: [mr2], merged: [] });
    expect(cache.getAllMergeRequests().map((m) => m.iid)).toEqual([1, 2]);

    // Total poll failure (both scopes undefined): MRs must NOT drop to 0
    cache.applyPollResult('acc1', {});
    expect(cache.getAllMergeRequests().map((m) => m.iid)).toEqual([1, 2]);

    // Partial failure (assigned fails, created updates cleanly)
    cache.applyPollResult('acc1', { created: [mr1], assigned: undefined });
    expect(cache.getAllMergeRequests().map((m) => m.iid)).toEqual([1, 2]);

    // Successful poll where mr1 was closed/merged
    cache.applyPollResult('acc1', { created: [], assigned: [mr2], merged: [] });
    expect(cache.getAllMergeRequests().map((m) => m.iid)).toEqual([2]);

    // Pruning removed account clears its entries
    cache.pruneAccounts([]);
    expect(cache.getAllMergeRequests()).toEqual([]);
  });
});
