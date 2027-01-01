import type {
  AccountConfig,
  CommitNode,
  CreateMergeRequestInput,
  EnvironmentDeployment,
  MergeRequest,
  MergeRequestComment,
  MergeRequestDiffFile,
  MergeRequestReviewer,
  PipelineJob,
  PipelineRun,
  PipelineStatus,
  ProjectPipelinesOverview,
  ProviderUser,
} from '../types/index.js';
import {
  classifyEnvironmentTier,
  rankMemberMatches,
  resolveVersionForSha,
  type GitProvider,
  type ListMergeRequestsOptions,
  type MergeOptions,
} from './types.js';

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
  merge_commit_sha?: string | null;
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

function mapUser(raw?: GitHubUserRaw | null): ProviderUser {
  if (!raw) {
    return { id: 'ghost', username: 'ghost', name: 'Deleted User' };
  }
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
    const raw = config.baseUrl.trim().replace(/\/+$/, '');
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    this.apiBase = withProto.includes('github.com') && !withProto.includes('api.github.com')
      ? 'https://api.github.com'
      : withProto;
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

  private async requestAllPages<T>(path: string, maxPages = 20): Promise<T[]> {
    const all: T[] = [];
    const sep = path.includes('?') ? '&' : '?';

    for (let page = 1; page <= maxPages; page++) {
      const pagePath = page === 1 ? path : `${path}${sep}page=${page}`;
      const batch = await this.request<T[]>(pagePath);
      if (!Array.isArray(batch) || batch.length === 0) break;
      all.push(...batch);
      if (batch.length < 100) break;
    }

    return all;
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
      mergeCommitSha: raw.merge_commit_sha ?? undefined,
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
    const raw = await this.request<GitHubUserRaw[]>(`/repos/${projectId}/collaborators?per_page=100`);
    const users = raw.map(mapUser);
    const q = query?.trim().toLowerCase() ?? '';
    if (!q) return rankMemberMatches(users);
    const filtered = users.filter(
      (u) => u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q),
    );
    return rankMemberMatches(filtered, q);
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
      this.requestAllPages<{ id: number; user: GitHubUserRaw; body: string; created_at: string }>(
        `/repos/${projectId}/issues/${iid}/comments?per_page=100`,
      ),
      this.requestAllPages<{
        id: number;
        user: GitHubUserRaw;
        body: string;
        path?: string;
        line?: number | null;
        original_line?: number | null;
        created_at: string;
      }>(`/repos/${projectId}/pulls/${iid}/comments?per_page=100`).catch(() => []),
      this.requestAllPages<GitHubReviewRaw>(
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

  private mapWorkflowRunStatus(status: string | null, conclusion: string | null): PipelineStatus {
    if (status === 'queued' || status === 'waiting' || status === 'requested' || status === 'pending') {
      return 'pending';
    }
    if (status === 'in_progress') return 'running';
    if (status === 'completed') {
      switch (conclusion) {
        case 'success':
        case 'neutral':
          return 'success';
        case 'failure':
        case 'timed_out':
        case 'action_required':
          return 'failed';
        case 'cancelled':
        case 'skipped':
        case 'stale':
          return 'canceled';
        default:
          return 'none';
      }
    }
    return 'none';
  }

  async getPipelinesOverview(projectId: string, limit = 30): Promise<ProjectPipelinesOverview> {
    const [runsData, deploymentsRaw, tagsRaw] = await Promise.all([
      this.request<{
        workflow_runs: Array<{
          id: number;
          run_number?: number;
          name?: string;
          head_branch: string | null;
          head_sha: string;
          status: string | null;
          conclusion: string | null;
          event?: string;
          html_url: string;
          created_at: string;
          updated_at: string;
          run_started_at?: string;
          actor?: GitHubUserRaw;
        }>;
      }>(`/repos/${projectId}/actions/runs?per_page=${limit}`).catch(() => ({ workflow_runs: [] })),
      this.request<
        Array<{
          id: number;
          sha: string;
          ref: string;
          environment: string;
          created_at: string;
          updated_at: string;
          creator?: GitHubUserRaw;
        }>
      >(`/repos/${projectId}/deployments?per_page=40`).catch(() => []),
      this.request<Array<{ name: string; commit: { sha: string } }>>(
        `/repos/${projectId}/tags?per_page=50`,
      ).catch(() => []),
    ]);

    const tagsBySha: Record<string, string[]> = {};
    for (const tag of tagsRaw) {
      if (!tag.commit?.sha) continue;
      if (!tagsBySha[tag.commit.sha]) tagsBySha[tag.commit.sha] = [];
      tagsBySha[tag.commit.sha].push(tag.name);
    }

    const pipelines: PipelineRun[] = runsData.workflow_runs.map((r) => {
      const startMs = r.run_started_at ? new Date(r.run_started_at).getTime() : NaN;
      const endMs = new Date(r.updated_at).getTime();
      const durationSec =
        r.status === 'completed' && Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
          ? Math.round((endMs - startMs) / 1000)
          : undefined;
      return {
        id: String(r.id),
        iid: r.run_number,
        accountId: this.accountId,
        provider: 'github',
        projectId,
        ref: r.head_branch ?? 'detached',
        sha: r.head_sha,
        status: this.mapWorkflowRunStatus(r.status, r.conclusion),
        source: r.event,
        name: r.name,
        webUrl: r.html_url,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        durationSec,
        actor: r.actor ? mapUser(r.actor) : undefined,
      };
    });

    const latestByEnv = new Map<string, (typeof deploymentsRaw)[number]>();
    for (const dep of deploymentsRaw) {
      const key = dep.environment.toLowerCase();
      if (!latestByEnv.has(key)) latestByEnv.set(key, dep);
    }

    const envMap = new Map<string, EnvironmentDeployment>();
    await Promise.all(
      Array.from(latestByEnv.entries()).map(async ([key, dep]) => {
        const statuses = await this.request<
          Array<{ state: string; environment_url?: string; target_url?: string }>
        >(`/repos/${projectId}/deployments/${dep.id}/statuses?per_page=1`).catch(() => []);
        const latestStatus = statuses[0];
        let mappedStatus: PipelineStatus = 'pending';
        if (latestStatus) {
          switch (latestStatus.state) {
            case 'success':
              mappedStatus = 'success';
              break;
            case 'failure':
            case 'error':
              mappedStatus = 'failed';
              break;
            case 'in_progress':
              mappedStatus = 'running';
              break;
            case 'inactive':
              mappedStatus = 'canceled';
              break;
            default:
              mappedStatus = 'pending';
          }
        }
        const { version, tag } = resolveVersionForSha(dep.sha, dep.ref, tagsBySha);
        envMap.set(key, {
          id: String(dep.id),
          environmentName: dep.environment,
          tier: classifyEnvironmentTier(dep.environment),
          status: mappedStatus,
          version,
          tag,
          sha: dep.sha,
          ref: dep.ref,
          deployedAt: dep.updated_at ?? dep.created_at,
          deployedBy: dep.creator ? mapUser(dep.creator) : undefined,
          externalUrl: latestStatus?.environment_url,
          webUrl: latestStatus?.target_url,
          source: 'environment',
        });
      }),
    );

    const hasTier = (tier: EnvironmentDeployment['tier']) =>
      Array.from(envMap.values()).some((e) => e.tier === tier);

    const inferFromBranch = (
      tier: 'dev' | 'uat' | 'prod',
      defaultName: string,
      matcher: (p: PipelineRun) => boolean,
    ) => {
      if (hasTier(tier)) return;
      const match =
        pipelines.find((p) => p.status === 'success' && matcher(p)) ??
        pipelines.find((p) => matcher(p));
      if (!match) return;
      const { version, tag } = resolveVersionForSha(match.sha, match.ref, tagsBySha);
      envMap.set(`__inferred_${tier}`, {
        id: `inferred-${tier}`,
        environmentName: defaultName,
        tier,
        status: match.status,
        version,
        tag,
        sha: match.sha,
        ref: match.ref,
        deployedAt: match.updatedAt,
        deployedBy: match.actor,
        pipelineId: match.id,
        pipelineUrl: match.webUrl,
        source: 'branch',
      });
    };

    inferFromBranch('dev', 'dev', (p) => /^(dev|develop|development)$/i.test(p.ref));
    inferFromBranch('uat', 'uat', (p) => /^(uat|staging|stage|preprod)$/i.test(p.ref));
    inferFromBranch(
      'prod',
      'prod',
      (p) => /^(prod|production|main|master)$/i.test(p.ref) || /^v\d+\.\d+/i.test(p.ref),
    );

    const tierOrder: Record<EnvironmentDeployment['tier'], number> = {
      dev: 0,
      uat: 1,
      prod: 2,
      other: 3,
    };
    const environments = Array.from(envMap.values()).sort(
      (a, b) => tierOrder[a.tier] - tierOrder[b.tier] || a.environmentName.localeCompare(b.environmentName),
    );

    return {
      accountId: this.accountId,
      provider: 'github',
      projectId,
      projectName: projectId.split('/').pop() ?? projectId,
      environments,
      pipelines,
      tagsBySha,
      fetchedAt: new Date().toISOString(),
    };
  }

  async getPipelineJobs(projectId: string, pipelineId: string): Promise<PipelineJob[]> {
    const data = await this.request<{
      jobs: Array<{
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        html_url?: string;
        started_at?: string | null;
        completed_at?: string | null;
      }>;
    }>(`/repos/${projectId}/actions/runs/${encodeURIComponent(pipelineId)}/jobs?per_page=100`);

    return data.jobs.map((j) => {
      const startMs = j.started_at ? new Date(j.started_at).getTime() : NaN;
      const endMs = j.completed_at ? new Date(j.completed_at).getTime() : NaN;
      const durationSec =
        Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
          ? Math.round((endMs - startMs) / 1000)
          : undefined;
      return {
        id: String(j.id),
        name: j.name,
        stage: 'workflow',
        status: this.mapWorkflowRunStatus(j.status, j.conclusion),
        durationSec,
        webUrl: j.html_url,
        startedAt: j.started_at ?? undefined,
        finishedAt: j.completed_at ?? undefined,
      };
    });
  }

  async retryPipeline(projectId: string, pipelineId: string): Promise<PipelineRun> {
    await this.request<void>(`/repos/${projectId}/actions/runs/${encodeURIComponent(pipelineId)}/rerun`, {
      method: 'POST',
    });
    const r = await this.request<{
      id: number;
      run_number?: number;
      name?: string;
      head_branch: string | null;
      head_sha: string;
      status: string | null;
      conclusion: string | null;
      event?: string;
      html_url: string;
      created_at: string;
      updated_at: string;
      actor?: GitHubUserRaw;
    }>(`/repos/${projectId}/actions/runs/${encodeURIComponent(pipelineId)}`);

    return {
      id: String(r.id),
      iid: r.run_number,
      accountId: this.accountId,
      provider: 'github',
      projectId,
      ref: r.head_branch ?? 'detached',
      sha: r.head_sha,
      status: this.mapWorkflowRunStatus(r.status, r.conclusion),
      source: r.event,
      name: r.name,
      webUrl: r.html_url,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      actor: r.actor ? mapUser(r.actor) : undefined,
    };
  }
}
