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

interface GitLabUserRaw {
  id: number;
  username: string;
  name: string;
  avatar_url?: string;
  bot?: boolean;
}

interface GitLabMRRaw {
  id: number;
  iid: number;
  project_id: number;
  title: string;
  description: string | null;
  state: 'opened' | 'merged' | 'closed';
  draft?: boolean;
  work_in_progress?: boolean;
  source_branch: string;
  target_branch: string;
  sha?: string;
  merge_commit_sha?: string | null;
  squash_commit_sha?: string | null;
  web_url: string;
  author: GitLabUserRaw;
  reviewers?: GitLabUserRaw[];
  has_conflicts?: boolean;
  blocking_discussions_resolved?: boolean;
  user_notes_count?: number;
  head_pipeline?: { status: string } | null;
  references?: { full?: string };
  created_at: string;
  updated_at: string;
}

interface GitLabApprovalsRaw {
  approvals_required?: number;
  approvals_left?: number;
  approved_by?: Array<{ user: GitLabUserRaw }>;
}

function mapUser(raw?: GitLabUserRaw | null): ProviderUser {
  if (!raw) {
    return { id: 'ghost', username: 'ghost', name: 'Deleted User' };
  }
  return {
    id: String(raw.id),
    username: raw.username ?? 'unknown',
    name: raw.name ?? raw.username ?? 'Unknown',
    avatarUrl: raw.avatar_url,
  };
}

function mapPipelineStatus(status?: string | null): PipelineStatus {
  switch (status) {
    case 'success':
      return 'success';
    case 'failed':
      return 'failed';
    case 'running':
    case 'preparing':
      return 'running';
    case 'pending':
    case 'created':
    case 'waiting_for_resource':
      return 'pending';
    case 'canceled':
    case 'skipped':
      return 'canceled';
    default:
      return 'none';
  }
}

export class GitLabProvider implements GitProvider {
  readonly accountId: string;
  readonly providerType = 'gitlab' as const;
  private readonly apiBase: string;
  private readonly token: string;

  constructor(config: AccountConfig) {
    this.accountId = config.id;
    this.token = config.token;
    const raw = config.baseUrl.trim().replace(/\/+$/, '');
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    this.apiBase = withProto.endsWith('/api/v4') ? withProto : `${withProto}/api/v4`;
  }

  private async requestRaw(path: string, init: RequestInit = {}): Promise<Response> {
    const url = `${this.apiBase}${path}`;
    let res: Response | undefined;
    let lastErr: unknown;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        res = await fetch(url, {
          ...init,
          signal: init.signal ?? AbortSignal.timeout(15000),
          headers: {
            'PRIVATE-TOKEN': this.token,
            'Content-Type': 'application/json',
            ...(init.headers ?? {}),
          },
        });
        break;
      } catch (err) {
        lastErr = err;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
      }
    }

    if (!res) {
      const cause =
        lastErr && typeof lastErr === 'object' && 'cause' in lastErr
          ? (lastErr as { cause?: { code?: string; message?: string } }).cause
          : undefined;
      const detail = cause?.code || cause?.message || (lastErr instanceof Error ? lastErr.message : String(lastErr));
      throw new Error(`GitLab network error (${url}): ${detail}`);
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GitLab API ${res.status} (${path}): ${text || res.statusText}`);
    }
    return res;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.requestRaw(path, init);
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private async requestAllPages<T>(path: string, maxPages = 50): Promise<T[]> {
    const all: T[] = [];
    const sep = path.includes('?') ? '&' : '?';
    let page = 1;

    while (page <= maxPages) {
      const pagePath = page === 1 ? path : `${path}${sep}page=${page}`;
      const res = await this.requestRaw(pagePath);
      const batch = (await res.json()) as T[];
      if (!Array.isArray(batch) || batch.length === 0) break;
      all.push(...batch);

      const nextPageHeader = res.headers.get('x-next-page');
      if (nextPageHeader !== null) {
        const nextPage = Number.parseInt(nextPageHeader.trim(), 10);
        if (!Number.isFinite(nextPage) || nextPage <= page) break;
        page = nextPage;
      } else {
        if (batch.length < 100) break;
        page += 1;
      }
    }

    return all;
  }

  private async enrichMergeRequest(raw: GitLabMRRaw, projectPathHint?: string): Promise<MergeRequest> {
    const pid = encodeURIComponent(String(raw.project_id));
    let approvals: GitLabApprovalsRaw = {};
    try {
      approvals = await this.request<GitLabApprovalsRaw>(`/projects/${pid}/merge_requests/${raw.iid}/approvals`);
    } catch {
      // Approvals endpoint may be restricted on some tiers
    }

    const approvedUserIds = new Set((approvals.approved_by ?? []).map((a) => String(a.user.id)));
    const reviewers: MergeRequestReviewer[] = (raw.reviewers ?? []).map((r) => ({
      user: mapUser(r),
      decision: approvedUserIds.has(String(r.id)) ? 'approved' : 'pending',
    }));

    // Include approvers not explicitly listed in reviewers
    for (const a of approvals.approved_by ?? []) {
      const uid = String(a.user.id);
      if (!reviewers.some((r) => r.user.id === uid)) {
        reviewers.push({ user: mapUser(a.user), decision: 'approved' });
      }
    }

    const approvalsCount = approvedUserIds.size;
    const approvalsRequired = approvals.approvals_required ?? 0;
    const pipelineStatus = mapPipelineStatus(raw.head_pipeline?.status);
    const hasConflicts = Boolean(raw.has_conflicts);
    const unresolvedThreads = raw.blocking_discussions_resolved === false ? 1 : 0;
    const draft = Boolean(raw.draft ?? raw.work_in_progress);
    const projectName =
      projectPathHint ??
      raw.references?.full?.split('!')[0] ??
      `project-${raw.project_id}`;

    const readyToMerge =
      raw.state === 'opened' &&
      !draft &&
      !hasConflicts &&
      unresolvedThreads === 0 &&
      approvalsCount >= approvalsRequired &&
      (pipelineStatus === 'success' || pipelineStatus === 'none');

    return {
      key: `${this.accountId}:${raw.project_id}:${raw.iid}`,
      accountId: this.accountId,
      provider: 'gitlab',
      projectId: String(raw.project_id),
      projectName,
      iid: raw.iid,
      title: raw.title,
      description: raw.description ?? '',
      state: raw.state,
      draft,
      sourceBranch: raw.source_branch,
      targetBranch: raw.target_branch,
      headSha: raw.sha,
      mergeCommitSha: raw.merge_commit_sha ?? raw.squash_commit_sha ?? undefined,
      webUrl: raw.web_url,
      author: mapUser(raw.author),
      reviewers,
      approvalsCount,
      approvalsRequired,
      hasConflicts,
      unresolvedThreads,
      commentCount: raw.user_notes_count ?? 0,
      pipelineStatus,
      readyToMerge,
      createdAt: raw.created_at,
      updatedAt: raw.updated_at,
    };
  }

  async getCurrentUser(): Promise<ProviderUser> {
    const raw = await this.request<GitLabUserRaw>('/user');
    return mapUser(raw);
  }

  async listMergeRequests(options: ListMergeRequestsOptions = {}): Promise<MergeRequest[]> {
    const params = new URLSearchParams({
      state: options.state ?? 'opened',
      per_page: '30',
      order_by: 'updated_at',
      sort: 'desc',
    });
    if (options.scope) params.set('scope', options.scope);

    const basePath = options.projectId
      ? `/projects/${encodeURIComponent(options.projectId)}/merge_requests`
      : '/merge_requests';

    const list = await this.request<GitLabMRRaw[]>(`${basePath}?${params.toString()}`);
    return Promise.all(list.map((mr) => this.enrichMergeRequest(mr, options.projectId)));
  }

  async getMergeRequest(projectId: string, iid: number): Promise<MergeRequest> {
    const pid = encodeURIComponent(projectId);
    const raw = await this.request<GitLabMRRaw>(`/projects/${pid}/merge_requests/${iid}`);
    return this.enrichMergeRequest(raw, projectId);
  }

  async createMergeRequest(input: CreateMergeRequestInput): Promise<MergeRequest> {
    const pid = encodeURIComponent(input.projectId);
    const title = input.draft && !input.title.startsWith('Draft:') ? `Draft: ${input.title}` : input.title;
    const raw = await this.request<GitLabMRRaw>(`/projects/${pid}/merge_requests`, {
      method: 'POST',
      body: JSON.stringify({
        source_branch: input.sourceBranch,
        target_branch: input.targetBranch,
        title,
        description: input.description ?? '',
        reviewer_ids: (input.reviewerIds ?? []).map((id) => Number(id)),
        labels: input.labels?.join(','),
        squash: input.squash,
        remove_source_branch: input.removeSourceBranch,
      }),
    });
    return this.enrichMergeRequest(raw, input.projectId);
  }

  async setDraft(projectId: string, iid: number, draft: boolean): Promise<MergeRequest> {
    const pid = encodeURIComponent(projectId);
    const current = await this.getMergeRequest(projectId, iid);
    const cleanTitle = current.title.replace(/^(?:draft|wip)\s*:\s*/i, '');
    const nextTitle = draft ? `Draft: ${cleanTitle}` : cleanTitle;
    await this.request(`/projects/${pid}/merge_requests/${iid}`, {
      method: 'PUT',
      body: JSON.stringify({ title: nextTitle }),
    });
    return this.getMergeRequest(projectId, iid);
  }

  async updateReviewers(projectId: string, iid: number, reviewerIds: string[]): Promise<MergeRequest> {
    const pid = encodeURIComponent(projectId);
    const raw = await this.request<GitLabMRRaw>(`/projects/${pid}/merge_requests/${iid}`, {
      method: 'PUT',
      body: JSON.stringify({
        reviewer_ids: reviewerIds.map((id) => Number(id)),
      }),
    });
    return this.enrichMergeRequest(raw, projectId);
  }

  async listProjectMembers(projectId: string, query?: string): Promise<ProviderUser[]> {
    const pid = encodeURIComponent(projectId);
    const params = new URLSearchParams({ per_page: '50' });
    const trimmed = query?.trim();
    if (trimmed) params.set('query', trimmed);
    const raw = await this.request<GitLabUserRaw[]>(`/projects/${pid}/members/all?${params.toString()}`);
    return rankMemberMatches(raw.map(mapUser), trimmed);
  }

  async approveMergeRequest(projectId: string, iid: number): Promise<void> {
    const pid = encodeURIComponent(projectId);
    await this.request(`/projects/${pid}/merge_requests/${iid}/approve`, { method: 'POST' });
  }

  async mergeMergeRequest(projectId: string, iid: number, options: MergeOptions = {}): Promise<void> {
    const pid = encodeURIComponent(projectId);
    await this.request(`/projects/${pid}/merge_requests/${iid}/merge`, {
      method: 'PUT',
      body: JSON.stringify({
        squash: options.squash,
        should_remove_source_branch: options.deleteSourceBranch,
        merge_commit_message: options.commitMessage,
      }),
    });
  }

  async listComments(projectId: string, iid: number): Promise<MergeRequestComment[]> {
    const pid = encodeURIComponent(projectId);
    type RawDiscussion = {
      id: string;
      individual_note: boolean;
      notes: Array<{
        id: number;
        author?: GitLabUserRaw | null;
        body: string;
        created_at: string;
        system: boolean;
        resolvable?: boolean;
        resolved?: boolean;
        resolved_by?: GitLabUserRaw | null;
        position?: {
          new_path?: string;
          old_path?: string;
          new_line?: number | null;
          old_line?: number | null;
        } | null;
      }>;
    };

    const discussions = await this.requestAllPages<RawDiscussion>(
      `/projects/${pid}/merge_requests/${iid}/discussions?per_page=100`,
    );

    const comments: MergeRequestComment[] = [];
    for (const d of discussions) {
      const userNotes = (d.notes ?? []).filter((n) => !n.system);
      if (userNotes.length === 0) continue;

      const resolvableNotes = userNotes.filter((n) => n.resolvable);
      const threadResolvable = resolvableNotes.length > 0;
      const threadResolved = threadResolvable
        ? resolvableNotes.every((n) => Boolean(n.resolved))
        : undefined;
      const resolvedByRaw = resolvableNotes.find((n) => n.resolved_by)?.resolved_by;

      for (const n of userNotes) {
        comments.push({
          id: String(n.id),
          author: mapUser(n.author),
          body: n.body ?? '',
          createdAt: n.created_at,
          system: n.system,
          filePath: n.position?.new_path ?? n.position?.old_path ?? undefined,
          line: n.position?.new_line ?? n.position?.old_line ?? undefined,
          isBot: Boolean(n.author?.bot) || Boolean(n.author?.username?.endsWith('[bot]')),
          kind: n.position ? ('inline' as const) : ('comment' as const),
          threadId: d.id,
          resolvable: threadResolvable,
          resolved: threadResolved,
          resolvedBy: resolvedByRaw ? mapUser(resolvedByRaw) : undefined,
        });
      }
    }

    return comments;
  }

  async resolveThread(
    projectId: string,
    iid: number,
    threadId: string,
    resolved: boolean,
  ): Promise<void> {
    const pid = encodeURIComponent(projectId);
    const did = encodeURIComponent(threadId);
    await this.request(`/projects/${pid}/merge_requests/${iid}/discussions/${did}`, {
      method: 'PUT',
      body: JSON.stringify({ resolved }),
    });
  }

  async addComment(projectId: string, iid: number, body: string): Promise<MergeRequestComment> {
    const pid = encodeURIComponent(projectId);
    const raw = await this.request<{
      id: number;
      author: GitLabUserRaw;
      body: string;
      created_at: string;
    }>(`/projects/${pid}/merge_requests/${iid}/notes`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
    return {
      id: String(raw.id),
      author: mapUser(raw.author),
      body: raw.body,
      createdAt: raw.created_at,
    };
  }

  async getMergeRequestDiffs(projectId: string, iid: number): Promise<MergeRequestDiffFile[]> {
    const pid = encodeURIComponent(projectId);
    const raw = await this.request<
      Array<{
        old_path: string;
        new_path: string;
        new_file: boolean;
        deleted_file: boolean;
        renamed_file: boolean;
        diff: string;
      }>
    >(`/projects/${pid}/merge_requests/${iid}/diffs`);

    return raw.map((d) => ({
      oldPath: d.old_path,
      newPath: d.new_path,
      status: d.new_file ? 'added' : d.deleted_file ? 'deleted' : d.renamed_file ? 'renamed' : 'modified',
      diff: d.diff,
    }));
  }

  async getCommitHistory(projectId: string, branch?: string, limit = 50): Promise<CommitNode[]> {
    const pid = encodeURIComponent(projectId);
    const params = new URLSearchParams({ per_page: String(limit) });
    if (branch) params.set('ref_name', branch);
    const raw = await this.request<
      Array<{
        id: string;
        parent_ids: string[];
        author_name: string;
        author_email: string;
        authored_date: string;
        title: string;
      }>
    >(`/projects/${pid}/repository/commits?${params.toString()}`);

    return raw.map((c) => ({
      hash: c.id,
      parents: c.parent_ids,
      authorName: c.author_name,
      authorEmail: c.author_email,
      timestamp: Math.floor(new Date(c.authored_date).getTime() / 1000),
      refs: [],
      message: c.title,
    }));
  }

  async getPipelinesOverview(projectId: string, limit = 30): Promise<ProjectPipelinesOverview> {
    const pid = encodeURIComponent(projectId);
    const [pipelinesRaw, envsRaw, deploymentsRaw, tagsRaw, successJobsRaw, mainPipelinesRaw, devPipelinesRaw] = await Promise.all([
      this.request<
        Array<{
          id: number;
          iid?: number;
          sha: string;
          ref: string;
          status: string;
          source?: string;
          web_url: string;
          created_at: string;
          updated_at: string;
          user?: GitLabUserRaw;
        }>
      >(`/projects/${pid}/pipelines?per_page=${limit}`),
      this.request<
        Array<{
          id: number;
          name: string;
          external_url?: string | null;
          state?: string;
          last_deployment?: {
            id: number;
            iid?: number;
            sha: string;
            ref: string;
            status: string;
            created_at: string;
            updated_at?: string;
            user?: GitLabUserRaw;
            deployable?: {
              web_url?: string;
              pipeline?: { id: number; web_url?: string };
            };
          } | null;
        }>
      >(`/projects/${pid}/environments?per_page=50`).catch(() => []),
      this.request<
        Array<{
          id: number;
          iid?: number;
          sha: string;
          ref: string;
          status: string;
          created_at: string;
          updated_at?: string;
          user?: GitLabUserRaw;
          environment?: { id: number; name: string; external_url?: string | null };
          deployable?: {
            web_url?: string;
            pipeline?: { id: number; web_url?: string };
          };
        }>
      >(`/projects/${pid}/deployments?order_by=created_at&sort=desc&per_page=50`).catch(() => []),
      this.request<
        Array<{
          name: string;
          target?: string;
          commit?: { id: string };
        }>
      >(`/projects/${pid}/repository/tags?per_page=100`).catch(() => []),
      this.request<
        Array<{
          id: number;
          name: string;
          stage: string;
          status: string;
          ref: string;
          web_url?: string;
          created_at: string;
          finished_at?: string | null;
          user?: GitLabUserRaw;
          commit?: { id: string; short_id?: string };
          pipeline?: { id: number; sha?: string; ref?: string; web_url?: string };
        }>
      >(`/projects/${pid}/jobs?scope[]=success&per_page=50`).catch(() => []),
      this.request<
        Array<{
          id: number;
          iid?: number;
          sha: string;
          ref: string;
          status: string;
          source?: string;
          web_url: string;
          created_at: string;
          updated_at: string;
          user?: GitLabUserRaw;
        }>
      >(`/projects/${pid}/pipelines?ref=main&status=success&per_page=3`).catch(() => []),
      this.request<
        Array<{
          id: number;
          iid?: number;
          sha: string;
          ref: string;
          status: string;
          source?: string;
          web_url: string;
          created_at: string;
          updated_at: string;
          user?: GitLabUserRaw;
        }>
      >(`/projects/${pid}/pipelines?ref=develop&status=success&per_page=3`).catch(() => []),
    ]);

    const tagsBySha: Record<string, string[]> = {};
    for (const tag of tagsRaw) {
      const sha = tag.commit?.id ?? tag.target;
      if (!sha) continue;
      if (!tagsBySha[sha]) tagsBySha[sha] = [];
      tagsBySha[sha].push(tag.name);
    }

    const pipelines: PipelineRun[] = pipelinesRaw.map((p) => ({
      id: String(p.id),
      iid: p.iid,
      accountId: this.accountId,
      provider: 'gitlab',
      projectId,
      ref: p.ref,
      sha: p.sha,
      status: mapPipelineStatus(p.status),
      source: p.source,
      webUrl: p.web_url,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      actor: p.user ? mapUser(p.user) : undefined,
    }));

    // Build environments from formal deployments + environments list
    const envMap = new Map<string, EnvironmentDeployment>();

    for (const dep of deploymentsRaw) {
      const envName = dep.environment?.name;
      if (!envName) continue;
      const key = envName.toLowerCase();
      if (envMap.has(key)) continue; // deploymentsRaw is sorted desc by created_at
      const { version, tag } = resolveVersionForSha(dep.sha, dep.ref, tagsBySha);
      envMap.set(key, {
        id: String(dep.environment?.id ?? dep.id),
        environmentName: envName,
        tier: classifyEnvironmentTier(envName),
        status: mapPipelineStatus(dep.status),
        version,
        tag,
        sha: dep.sha,
        ref: dep.ref,
        deployedAt: dep.updated_at ?? dep.created_at,
        deployedBy: dep.user ? mapUser(dep.user) : undefined,
        pipelineId: dep.deployable?.pipeline?.id ? String(dep.deployable.pipeline.id) : undefined,
        pipelineUrl: dep.deployable?.pipeline?.web_url,
        externalUrl: dep.environment?.external_url ?? undefined,
        webUrl: dep.deployable?.web_url,
        source: 'environment',
      });
    }

    for (const env of envsRaw) {
      const key = env.name.toLowerCase();
      if (envMap.has(key)) {
        const existing = envMap.get(key)!;
        if (!existing.externalUrl && env.external_url) {
          existing.externalUrl = env.external_url;
        }
        continue;
      }
      const dep = env.last_deployment;
      if (!dep) continue;
      const { version, tag } = resolveVersionForSha(dep.sha, dep.ref, tagsBySha);
      envMap.set(key, {
        id: String(env.id),
        environmentName: env.name,
        tier: classifyEnvironmentTier(env.name),
        status: mapPipelineStatus(dep.status),
        version,
        tag,
        sha: dep.sha,
        ref: dep.ref,
        deployedAt: dep.updated_at ?? dep.created_at,
        deployedBy: dep.user ? mapUser(dep.user) : undefined,
        pipelineId: dep.deployable?.pipeline?.id ? String(dep.deployable.pipeline.id) : undefined,
        pipelineUrl: dep.deployable?.pipeline?.web_url,
        externalUrl: env.external_url ?? undefined,
        webUrl: dep.deployable?.web_url,
        source: 'environment',
      });
    }

    // Fallback 1: infer missing DEV / UAT / PROD tiers from successful deploy jobs
    const hasTier = (tier: EnvironmentDeployment['tier']) =>
      Array.from(envMap.values()).some((e) => e.tier === tier);

    for (const job of successJobsRaw) {
      const isDeployJob =
        /deploy|release|publish|promote/i.test(job.name) ||
        /deploy|release/i.test(job.stage);
      if (!isDeployJob) continue;
      const tier = classifyEnvironmentTier(job.name);
      if (tier === 'other' || hasTier(tier)) continue;
      const sha = job.commit?.id ?? job.pipeline?.sha ?? '';
      if (!sha) continue;
      const ref = job.ref ?? job.pipeline?.ref ?? '';
      const { version, tag } = resolveVersionForSha(sha, ref, tagsBySha);
      envMap.set(`__job_${tier}`, {
        id: `job-${job.id}`,
        environmentName: job.name,
        tier,
        status: mapPipelineStatus(job.status),
        version,
        tag,
        sha,
        ref,
        deployedAt: job.finished_at ?? job.created_at,
        deployedBy: job.user ? mapUser(job.user) : undefined,
        pipelineId: job.pipeline?.id ? String(job.pipeline.id) : undefined,
        pipelineUrl: job.pipeline?.web_url ?? job.web_url,
        webUrl: job.web_url,
        source: 'job',
      });
    }

    // Fallback 2: infer still-missing DEV / UAT / PROD tiers from latest matching branch/tag pipelines
    const allCandidatePipelines: PipelineRun[] = [
      ...pipelines,
      ...[...mainPipelinesRaw, ...devPipelinesRaw].map((p) => ({
        id: String(p.id),
        iid: p.iid,
        accountId: this.accountId,
        provider: 'gitlab' as const,
        projectId,
        ref: p.ref,
        sha: p.sha,
        status: mapPipelineStatus(p.status),
        source: p.source,
        webUrl: p.web_url,
        createdAt: p.created_at,
        updatedAt: p.updated_at,
        actor: p.user ? mapUser(p.user) : undefined,
      })),
    ];

    const inferFromBranch = (
      tier: 'dev' | 'uat' | 'prod',
      defaultName: string,
      matcher: (p: PipelineRun) => boolean,
    ) => {
      if (hasTier(tier)) return;
      const match =
        allCandidatePipelines.find((p) => p.status === 'success' && matcher(p)) ??
        allCandidatePipelines.find((p) => matcher(p));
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
    inferFromBranch('uat', 'uat', (p) => /^(uat|staging|stage|preprod|release\/.+)$/i.test(p.ref));
    inferFromBranch(
      'prod',
      'prod',
      (p) => /^(prod|production|main|master)$/i.test(p.ref) || /^v?\d+\.\d+/i.test(p.ref),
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
      provider: 'gitlab',
      projectId,
      projectName: projectId.split('/').pop() ?? projectId,
      environments,
      pipelines,
      tagsBySha,
      fetchedAt: new Date().toISOString(),
    };
  }

  async getPipelineJobs(projectId: string, pipelineId: string): Promise<PipelineJob[]> {
    const pid = encodeURIComponent(projectId);
    const raw = await this.request<
      Array<{
        id: number;
        name: string;
        stage: string;
        status: string;
        duration?: number | null;
        web_url?: string;
        started_at?: string | null;
        finished_at?: string | null;
        allow_failure?: boolean;
      }>
    >(`/projects/${pid}/pipelines/${encodeURIComponent(pipelineId)}/jobs?per_page=100`);

    return raw.map((j) => ({
      id: String(j.id),
      name: j.name,
      stage: j.stage,
      status: mapPipelineStatus(j.status),
      durationSec: typeof j.duration === 'number' ? Math.round(j.duration) : undefined,
      webUrl: j.web_url,
      startedAt: j.started_at ?? undefined,
      finishedAt: j.finished_at ?? undefined,
      allowFailure: j.allow_failure,
    }));
  }

  async retryPipeline(projectId: string, pipelineId: string): Promise<PipelineRun> {
    const pid = encodeURIComponent(projectId);
    const p = await this.request<{
      id: number;
      iid?: number;
      sha: string;
      ref: string;
      status: string;
      source?: string;
      web_url: string;
      created_at: string;
      updated_at: string;
      user?: GitLabUserRaw;
    }>(`/projects/${pid}/pipelines/${encodeURIComponent(pipelineId)}/retry`, {
      method: 'POST',
    });

    return {
      id: String(p.id),
      iid: p.iid,
      accountId: this.accountId,
      provider: 'gitlab',
      projectId,
      ref: p.ref,
      sha: p.sha,
      status: mapPipelineStatus(p.status),
      source: p.source,
      webUrl: p.web_url,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      actor: p.user ? mapUser(p.user) : undefined,
    };
  }
}
