import type {
  AccountConfig,
  CommitNode,
  CreateMergeRequestInput,
  MergeRequest,
  MergeRequestComment,
  MergeRequestDiffFile,
  MergeRequestReviewer,
  PipelineStatus,
  ProviderUser,
} from '../types/index.js';
import type { GitProvider, ListMergeRequestsOptions, MergeOptions } from './types.js';

interface GitHubUserRaw {
  id: number;
  login: string;
  name?: string | null;
  avatar_url?: string;
  type?: string;
}

interface GitHubPRRaw {
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  merged_at?: string | null;
  draft?: boolean;
  html_url: string;
  user: GitHubUserRaw;
  head: { ref: string; sha: string };
  base: { ref: string; repo?: { full_name: string } };
  requested_reviewers?: GitHubUserRaw[];
  mergeable?: boolean | null;
  comments?: number;
  review_comments?: number;
  created_at: string;
  updated_at: string;
}

interface GitHubReviewRaw {
  id: number;
  user: GitHubUserRaw;
  state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING';
  body?: string | null;
  submitted_at: string;
}

function mapUser(raw: GitHubUserRaw): ProviderUser {
  return {
    id: raw.login,
    username: raw.login,
    name: raw.name ?? raw.login,
    avatarUrl: raw.avatar_url,
  };
}

export class GitHubProvider implements GitProvider {
  readonly accountId: string;
  readonly providerType = 'github' as const;
  private readonly apiBase: string;
  private readonly token: string;

  constructor(config: AccountConfig) {
    this.accountId = config.id;
    this.token = config.token;
    const clean = config.baseUrl.replace(/\/+$/, '');
    this.apiBase = clean.includes('github.com') && !clean.includes('api.github.com')
      ? 'https://api.github.com'
      : clean;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.apiBase}${path}`, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GitHub API ${res.status} (${path}): ${text || res.statusText}`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private async getCheckStatus(projectId: string, sha: string): Promise<PipelineStatus> {
    try {
      const data = await this.request<{
        check_runs: Array<{ status: string; conclusion: string | null }>;
      }>(`/repos/${projectId}/commits/${sha}/check-runs`);
      if (!data.check_runs.length) return 'none';
      if (data.check_runs.some((r) => r.status !== 'completed')) return 'running';
      if (data.check_runs.some((r) => r.conclusion === 'failure' || r.conclusion === 'timed_out')) {
        return 'failed';
      }
      if (data.check_runs.every((r) => r.conclusion === 'success' || r.conclusion === 'neutral' || r.conclusion === 'skipped')) {
        return 'success';
      }
      return 'pending';
    } catch {
      return 'none';
    }
  }

  private async enrichPullRequest(raw: GitHubPRRaw, projectId: string): Promise<MergeRequest> {
    const [reviews, pipelineStatus] = await Promise.all([
      this.request<GitHubReviewRaw[]>(`/repos/${projectId}/pulls/${raw.number}/reviews`).catch(() => []),
      this.getCheckStatus(projectId, raw.head.sha),
    ]);

    const latestByUser = new Map<string, GitHubReviewRaw>();
    for (const rev of reviews) {
      if (rev.state === 'PENDING' || rev.state === 'DISMISSED') continue;
      latestByUser.set(rev.user.login, rev);
    }

    const reviewersMap = new Map<string, MergeRequestReviewer>();
    for (const req of raw.requested_reviewers ?? []) {
      reviewersMap.set(req.login, { user: mapUser(req), decision: 'pending' });
    }
    for (const [login, rev] of latestByUser.entries()) {
      const decision =
        rev.state === 'APPROVED'
          ? 'approved'
          : rev.state === 'CHANGES_REQUESTED'
            ? 'changes_requested'
            : 'commented';
      reviewersMap.set(login, { user: mapUser(rev.user), decision });
    }

    const reviewers = Array.from(reviewersMap.values());
    const approvalsCount = reviewers.filter((r) => r.decision === 'approved').length;
    const hasChangesRequested = reviewers.some((r) => r.decision === 'changes_requested');
    const state = raw.merged_at ? 'merged' : raw.state === 'open' ? 'opened' : 'closed';
    const hasConflicts = raw.mergeable === false;
    const draft = Boolean(raw.draft);

    const readyToMerge =
      state === 'opened' &&
      !draft &&
      !hasConflicts &&
      !hasChangesRequested &&
      approvalsCount >= 1 &&
      (pipelineStatus === 'success' || pipelineStatus === 'none');

    return {
      key: `${this.accountId}:${projectId}:${raw.number}`,
      accountId: this.accountId,
      provider: 'github',
      projectId,
      projectName: raw.base.repo?.full_name ?? projectId,
      iid: raw.number,
      title: raw.title,
      description: raw.body ?? '',
      state,
      draft,
      sourceBranch: raw.head.ref,
      targetBranch: raw.base.ref,
      headSha: raw.head.sha,
      webUrl: raw.html_url,
      author: mapUser(raw.user),
      reviewers,
      approvalsCount,
      approvalsRequired: 1,
      hasConflicts,
      unresolvedThreads: hasChangesRequested ? 1 : 0,
      commentCount: (raw.comments ?? 0) + (raw.review_comments ?? 0),
      pipelineStatus,
      readyToMerge,
      createdAt: raw.created_at,
      updatedAt: raw.updated_at,
    };
  }

  async getCurrentUser(): Promise<ProviderUser> {
    const raw = await this.request<GitHubUserRaw>('/user');
    return mapUser(raw);
  }

  async listMergeRequests(options: ListMergeRequestsOptions = {}): Promise<MergeRequest[]> {
    const state = options.state === 'opened' ? 'open' : options.state ?? 'open';
    if (options.projectId) {
      const list = await this.request<GitHubPRRaw[]>(
        `/repos/${options.projectId}/pulls?state=${state}&per_page=30&sort=updated&direction=desc`,
      );
      return Promise.all(list.map((pr) => this.enrichPullRequest(pr, options.projectId!)));
    }

    const user = await this.getCurrentUser();
    const qualifier =
      options.scope === 'assigned_to_me'
        ? `review-requested:${user.username}`
        : `author:${user.username}`;
    const searchState = state === 'all' ? '' : `is:${state}`;
    const q = encodeURIComponent(`is:pr ${searchState} ${qualifier}`.trim());
    const result = await this.request<{
      items: Array<{ number: number; repository_url: string }>;
    }>(`/search/issues?q=${q}&per_page=20&sort=updated&order=desc`);

    const prs = await Promise.all(
      result.items.map((item) => {
        const repoPath = item.repository_url.split('/repos/')[1];
        return this.getMergeRequest(repoPath, item.number);
      }),
    );
    return prs;
  }

  async getMergeRequest(projectId: string, iid: number): Promise<MergeRequest> {
    const raw = await this.request<GitHubPRRaw>(`/repos/${projectId}/pulls/${iid}`);
    return this.enrichPullRequest(raw, projectId);
  }

  async createMergeRequest(input: CreateMergeRequestInput): Promise<MergeRequest> {
    const raw = await this.request<GitHubPRRaw>(`/repos/${input.projectId}/pulls`, {
      method: 'POST',
      body: JSON.stringify({
        title: input.title,
        body: input.description ?? '',
        head: input.sourceBranch,
        base: input.targetBranch,
        draft: Boolean(input.draft),
      }),
    });
    if (input.reviewerIds?.length) {
      return this.updateReviewers(input.projectId, raw.number, input.reviewerIds);
    }
    return this.enrichPullRequest(raw, input.projectId);
  }

  private async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const graphqlUrl = this.apiBase.endsWith('/api/v3')
      ? this.apiBase.replace(/\/api\/v3$/, '/api/graphql')
      : `${this.apiBase}/graphql`;

    const res = await fetch(graphqlUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GitHub GraphQL ${res.status}: ${text || res.statusText}`);
    }
    const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
    if (json.errors?.length) {
      throw new Error(`GitHub GraphQL error: ${json.errors.map((e) => e.message).join('; ')}`);
    }
    return json.data as T;
  }

  async setDraft(projectId: string, iid: number, draft: boolean): Promise<MergeRequest> {
    const pr = await this.request<{ node_id: string }>(`/repos/${projectId}/pulls/${iid}`);
    const mutation = draft
      ? 'mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { isDraft } } }'
      : 'mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }';

    await this.graphql(mutation, { id: pr.node_id });
    return this.getMergeRequest(projectId, iid);
  }

  async updateReviewers(projectId: string, iid: number, reviewerIds: string[]): Promise<MergeRequest> {
    await this.request(`/repos/${projectId}/pulls/${iid}/requested_reviewers`, {
      method: 'POST',
      body: JSON.stringify({ reviewers: reviewerIds }),
    });
    return this.getMergeRequest(projectId, iid);
  }

  async listProjectMembers(projectId: string, query?: string): Promise<ProviderUser[]> {
    const raw = await this.request<GitHubUserRaw[]>(`/repos/${projectId}/collaborators?per_page=50`);
    const users = raw.map(mapUser);
    if (!query) return users;
    const q = query.toLowerCase();
    return users.filter((u) => u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q));
  }

  async approveMergeRequest(projectId: string, iid: number): Promise<void> {
    await this.request(`/repos/${projectId}/pulls/${iid}/reviews`, {
      method: 'POST',
      body: JSON.stringify({ event: 'APPROVE' }),
    });
  }

  async mergeMergeRequest(projectId: string, iid: number, options: MergeOptions = {}): Promise<void> {
    await this.request(`/repos/${projectId}/pulls/${iid}/merge`, {
      method: 'PUT',
      body: JSON.stringify({
        merge_method: options.squash ? 'squash' : 'merge',
        commit_title: options.commitMessage,
      }),
    });
  }

  async listComments(projectId: string, iid: number): Promise<MergeRequestComment[]> {
    const isBotUser = (u?: GitHubUserRaw | null) =>
      Boolean(u && (u.type === 'Bot' || u.login.endsWith('[bot]')));

    const [owner, name] = projectId.split('/');

    const [issueComments, inlineComments, reviews, reviewThreads] = await Promise.all([
      this.request<
        Array<{ id: number; user: GitHubUserRaw; body: string; created_at: string }>
      >(`/repos/${projectId}/issues/${iid}/comments?per_page=100`),
      this.request<
        Array<{
          id: number;
          user: GitHubUserRaw;
          body: string;
          path?: string;
          line?: number | null;
          original_line?: number | null;
          created_at: string;
        }>
      >(`/repos/${projectId}/pulls/${iid}/comments?per_page=100`).catch(() => []),
      this.request<GitHubReviewRaw[]>(
        `/repos/${projectId}/pulls/${iid}/reviews?per_page=100`,
      ).catch(() => []),
      owner && name
        ? this.graphql<{
            repository?: {
              pullRequest?: {
                reviewThreads?: {
                  nodes?: Array<{
                    id: string;
                    isResolved: boolean;
                    comments?: { nodes?: Array<{ databaseId?: number | null }> };
                  }>;
                };
              };
            };
          }>(
            `query($owner: String!, $name: String!, $number: Int!) {
              repository(owner: $owner, name: $name) {
                pullRequest(number: $number) {
                  reviewThreads(first: 100) {
                    nodes {
                      id
                      isResolved
                      comments(first: 50) {
                        nodes { databaseId }
                      }
                    }
                  }
                }
              }
            }`,
            { owner, name, number: iid },
          )
            .then((d) => d?.repository?.pullRequest?.reviewThreads?.nodes ?? [])
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const threadByCommentId = new Map<number, { threadId: string; resolved: boolean }>();
    for (const thread of reviewThreads) {
      for (const c of thread.comments?.nodes ?? []) {
        if (typeof c.databaseId === 'number') {
          threadByCommentId.set(c.databaseId, {
            threadId: thread.id,
            resolved: Boolean(thread.isResolved),
          });
        }
      }
    }

    const combined: MergeRequestComment[] = [
      ...issueComments.map((c) => ({
        id: `issue-${c.id}`,
        author: mapUser(c.user),
        body: c.body,
        createdAt: c.created_at,
        isBot: isBotUser(c.user),
        kind: 'comment' as const,
      })),
      ...inlineComments.map((c) => {
        const thread = threadByCommentId.get(c.id);
        return {
          id: `inline-${c.id}`,
          author: mapUser(c.user),
          body: c.body,
          createdAt: c.created_at,
          filePath: c.path,
          line: c.line ?? c.original_line ?? undefined,
          isBot: isBotUser(c.user),
          kind: 'inline' as const,
          threadId: thread?.threadId,
          resolvable: Boolean(thread),
          resolved: thread ? thread.resolved : undefined,
        };
      }),
      ...reviews
        .filter((r) => Boolean(r.body && r.body.trim().length > 0))
        .map((r) => ({
          id: `review-${r.id}`,
          author: mapUser(r.user),
          body: r.body!.trim(),
          createdAt: r.submitted_at,
          isBot: isBotUser(r.user),
          kind: 'review' as const,
        })),
    ];

    return combined.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
  }

  async resolveThread(
    _projectId: string,
    _iid: number,
    threadId: string,
    resolved: boolean,
  ): Promise<void> {
    const mutation = resolved
      ? 'mutation($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }'
      : 'mutation($id: ID!) { unresolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }';
    await this.graphql(mutation, { id: threadId });
  }

  async addComment(projectId: string, iid: number, body: string): Promise<MergeRequestComment> {
    const raw = await this.request<{ id: number; user: GitHubUserRaw; body: string; created_at: string }>(
      `/repos/${projectId}/issues/${iid}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ body }),
      },
    );
    return {
      id: String(raw.id),
      author: mapUser(raw.user),
      body: raw.body,
      createdAt: raw.created_at,
    };
  }

  async getMergeRequestDiffs(projectId: string, iid: number): Promise<MergeRequestDiffFile[]> {
    const raw = await this.request<
      Array<{
        filename: string;
        previous_filename?: string;
        status: 'added' | 'modified' | 'removed' | 'renamed';
        patch?: string;
      }>
    >(`/repos/${projectId}/pulls/${iid}/files?per_page=100`);
    return raw.map((f) => ({
      oldPath: f.previous_filename ?? f.filename,
      newPath: f.filename,
      status: f.status === 'removed' ? 'deleted' : f.status,
      diff: f.patch ?? '',
    }));
  }

  async getCommitHistory(projectId: string, branch?: string, limit = 50): Promise<CommitNode[]> {
    const params = new URLSearchParams({ per_page: String(limit) });
    if (branch) params.set('sha', branch);
    const raw = await this.request<
      Array<{
        sha: string;
        parents: Array<{ sha: string }>;
        commit: {
          message: string;
          author: { name: string; email: string; date: string };
        };
      }>
    >(`/repos/${projectId}/commits?${params.toString()}`);

    return raw.map((c) => ({
      hash: c.sha,
      parents: c.parents.map((p) => p.sha),
      authorName: c.commit.author.name,
      authorEmail: c.commit.author.email,
      timestamp: Math.floor(new Date(c.commit.author.date).getTime() / 1000),
      refs: [],
      message: c.commit.message.split('\n')[0],
    }));
  }
}
