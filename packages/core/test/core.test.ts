import { describe, expect, it } from 'bun:test';
import { NotificationEngine } from '../src/notifications/engine.js';
import { AccountMRPollCache } from '../src/notifications/poll-cache.js';
import { buildCommitGraph } from '../src/graph/layout.js';
import { GitLabProvider } from '../src/providers/gitlab.js';
import { classifyEnvironmentTier, parseRemoteUrl, rankMemberMatches, resolveVersionForSha } from '../src/providers/types.js';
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

  it('paginates discussions past 100 entries and handles null/deleted note authors', async () => {
    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (!url.includes('&page=')) {
        const page1 = Array.from({ length: 100 }, (_, i) => ({
          id: `sys-${i}`,
          individual_note: true,
          notes: [
            {
              id: i + 1,
              author: null,
              body: 'added 1 commit',
              created_at: '2026-01-01T00:00:00Z',
              system: true,
            },
          ],
        }));
        return new Response(JSON.stringify(page1), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(
        JSON.stringify([
          {
            id: 'disc-page2',
            individual_note: true,
            notes: [
              {
                id: 999,
                author: null,
                body: 'Comment from deleted user on page 2',
                created_at: '2026-01-02T00:00:00Z',
                system: false,
              },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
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
      expect(requestedUrls).toHaveLength(2);
      expect(comments).toHaveLength(1);
      expect(comments[0].author.username).toBe('ghost');
      expect(comments[0].body).toBe('Comment from deleted user on page 2');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('paginates discussions past 5 pages (500+ discussions) and respects x-next-page', async () => {
    const originalFetch = globalThis.fetch;
    const requestedPages: number[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const match = url.match(/[?&]page=(\d+)/);
      const page = match ? Number(match[1]) : 1;
      requestedPages.push(page);

      if (page <= 5) {
        const systemBatch = Array.from({ length: 100 }, (_, i) => ({
          id: `sys-${page}-${i}`,
          individual_note: true,
          notes: [
            {
              id: page * 1000 + i,
              author: { id: 1, username: 'alice', name: 'Alice', avatar_url: '' },
              body: 'added 1 commit',
              created_at: '2026-01-01T00:00:00Z',
              system: true,
            },
          ],
        }));
        return new Response(JSON.stringify(systemBatch), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'x-next-page': String(page + 1),
          },
        });
      }

      return new Response(
        JSON.stringify([
          {
            id: 'disc-page6',
            individual_note: true,
            notes: [
              {
                id: 6001,
                author: { id: 2, username: 'bob', name: 'Bob', avatar_url: '' },
                body: 'Latest review comment on page 6',
                created_at: '2026-01-03T00:00:00Z',
                system: false,
              },
            ],
          },
        ]),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'x-next-page': '',
          },
        },
      );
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
      expect(requestedPages).toEqual([1, 2, 3, 4, 5, 6]);
      expect(comments).toHaveLength(1);
      expect(comments[0].body).toBe('Latest review comment on page 6');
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

describe('pipelines & environment version helpers', () => {
  it('classifies dev, uat, prod, and other environment names', () => {
    expect(classifyEnvironmentTier('dev')).toBe('dev');
    expect(classifyEnvironmentTier('development-us')).toBe('dev');
    expect(classifyEnvironmentTier('uat')).toBe('uat');
    expect(classifyEnvironmentTier('staging')).toBe('uat');
    expect(classifyEnvironmentTier('pre-prod')).toBe('uat');
    expect(classifyEnvironmentTier('prod')).toBe('prod');
    expect(classifyEnvironmentTier('production')).toBe('prod');
    expect(classifyEnvironmentTier('load-test')).toBe('other');
  });

  it('resolves semver tags over short SHAs when available', () => {
    const tagsBySha = {
      'abcdef1234567890': ['latest', 'v2.4.1'],
    };
    expect(resolveVersionForSha('abcdef1234567890', 'main', tagsBySha)).toEqual({
      version: 'v2.4.1',
      tag: 'v2.4.1',
    });
    expect(resolveVersionForSha('9999888877776666', 'develop', tagsBySha)).toEqual({
      version: '99998888',
    });
  });

  it('fetches GitLab pipelines overview with DEV/UAT/PROD environments and jobs', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/pipelines?')) {
        return new Response(
          JSON.stringify([
            {
              id: 501,
              iid: 88,
              sha: 'aaaa1111bbbb2222',
              ref: 'develop',
              status: 'running',
              source: 'push',
              web_url: 'https://gitlab.example.com/team/repo/-/pipelines/501',
              created_at: '2026-12-29T13:00:00Z',
              updated_at: '2026-12-29T13:02:00Z',
              user: { id: 1, username: 'pedro', name: 'Pedro' },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/environments?')) {
        return new Response(
          JSON.stringify([
            { id: 1, name: 'dev', external_url: 'https://dev.example.com' },
            { id: 2, name: 'uat', external_url: 'https://uat.example.com' },
            { id: 3, name: 'production', external_url: 'https://example.com' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/deployments?')) {
        return new Response(
          JSON.stringify([
            {
              id: 901,
              sha: 'aaaa1111bbbb2222',
              ref: 'develop',
              status: 'success',
              created_at: '2026-12-29T12:55:00Z',
              environment: { id: 1, name: 'dev', external_url: 'https://dev.example.com' },
            },
            {
              id: 900,
              sha: 'cccc3333dddd4444',
              ref: 'v1.9.0',
              status: 'success',
              created_at: '2026-12-28T10:00:00Z',
              environment: { id: 3, name: 'production', external_url: 'https://example.com' },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/repository/tags?')) {
        return new Response(
          JSON.stringify([{ name: 'v1.9.0', commit: { id: 'cccc3333dddd4444' } }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/pipelines/501/jobs')) {
        return new Response(
          JSON.stringify([
            { id: 71, name: 'build', stage: 'build', status: 'success', duration: 32 },
            { id: 72, name: 'deploy-dev', stage: 'deploy', status: 'running', duration: 12 },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('[]', { status: 200 });
    }) as typeof fetch;

    try {
      const provider = new GitLabProvider({
        id: 'acc-gl',
        name: 'GitLab',
        provider: 'gitlab',
        baseUrl: 'https://gitlab.example.com',
        token: 'tok-test',
      });

      const overview = await provider.getPipelinesOverview('team/repo');
      expect(overview.pipelines).toHaveLength(1);
      expect(overview.pipelines[0].status).toBe('running');
      expect(overview.environments.map((e) => e.tier)).toEqual(['dev', 'prod']);
      expect(overview.environments[0].version).toBe('aaaa1111');
      expect(overview.environments[1].version).toBe('v1.9.0');
      expect(overview.environments[1].tag).toBe('v1.9.0');

      const jobs = await provider.getPipelineJobs('team/repo', '501');
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toMatchObject({ name: 'build', stage: 'build', status: 'success', durationSec: 32 });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('infers UAT and PROD from successful deploy jobs on release/main branches when formal environments are absent', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/jobs?scope%5B%5D=success') || url.includes('/jobs?scope[]=success')) {
        return new Response(
          JSON.stringify([
            {
              id: 19371693281,
              name: 'deploy-uat',
              stage: 'deploy',
              status: 'success',
              ref: 'release/0.1',
              web_url: 'https://gitlab.example.com/team/repo/-/jobs/19371693281',
              created_at: '2026-12-28T23:20:00Z',
              finished_at: '2026-12-28T23:21:21Z',
              commit: { id: '5b68b3fd00000000' },
              pipeline: { id: 3257621905, web_url: 'https://gitlab.example.com/team/repo/-/pipelines/3257621905' },
            },
            {
              id: 19053324660,
              name: 'deploy-prod',
              stage: 'deploy',
              status: 'success',
              ref: 'main',
              web_url: 'https://gitlab.example.com/team/repo/-/jobs/19053324660',
              created_at: '2026-12-16T20:00:00Z',
              finished_at: '2026-12-16T20:05:18Z',
              commit: { id: '9f8bec2400000000' },
              pipeline: { id: 3209597712, web_url: 'https://gitlab.example.com/team/repo/-/pipelines/3209597712' },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/repository/tags?')) {
        return new Response(
          JSON.stringify([
            { name: '0.1.25', commit: { id: '5b68b3fd00000000' } },
            { name: '0.1.24', commit: { id: '9f8bec2400000000' } },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    try {
      const provider = new GitLabProvider({
        id: 'acc-gl',
        name: 'GitLab',
        provider: 'gitlab',
        baseUrl: 'https://gitlab.example.com',
        token: 'tok-test',
      });

      const overview = await provider.getPipelinesOverview('the-ce-shop/ab-website-2');
      expect(overview.environments.map((e) => e.tier)).toEqual(['uat', 'prod']);
      expect(overview.environments[0]).toMatchObject({
        tier: 'uat',
        source: 'job',
        environmentName: 'deploy-uat',
        version: '0.1.25',
        ref: 'release/0.1',
      });
      expect(overview.environments[1]).toMatchObject({
        tier: 'prod',
        source: 'job',
        environmentName: 'deploy-prod',
        version: '0.1.24',
        ref: 'main',
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('rankMemberMatches', () => {
  it('ranks exact and prefix matches first and deduplicates repeated member IDs', () => {
    const members = [
      { id: '1', username: 'alice.smith', name: 'Alice Smith', avatarUrl: '' },
      { id: '2', username: 'jdelucian', name: 'Jean Delucian', avatarUrl: '' },
      { id: '3', username: 'john.lucian', name: 'John Lucian', avatarUrl: '' },
      { id: '4', username: 'lucian.dev', name: 'Lucian Popescu', avatarUrl: '' },
      { id: '4', username: 'lucian.dev', name: 'Lucian Popescu', avatarUrl: '' },
      { id: '5', username: 'lucian', name: 'Lucian', avatarUrl: '' },
    ];

    const ranked = rankMemberMatches(members, 'lucian');
    expect(ranked.map((m) => m.id)).toEqual(['5', '4', '3', '2', '1']);
  });
});
