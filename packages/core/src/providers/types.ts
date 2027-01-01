import type {
  CommitNode,
  CreateMergeRequestInput,
  EnvironmentTier,
  MergeRequest,
  MergeRequestComment,
  MergeRequestDiffFile,
  PipelineJob,
  PipelineRun,
  ProjectPipelinesOverview,
  ProviderType,
  ProviderUser,
} from '../types/index.js';

export interface ListMergeRequestsOptions {
  projectId?: string;
  scope?: 'created_by_me' | 'assigned_to_me' | 'all';
  state?: 'opened' | 'merged' | 'closed' | 'all';
}

export interface MergeOptions {
  squash?: boolean;
  deleteSourceBranch?: boolean;
  commitMessage?: string;
}

export interface GitProvider {
  readonly accountId: string;
  readonly providerType: ProviderType;

  getCurrentUser(): Promise<ProviderUser>;
  listMergeRequests(options?: ListMergeRequestsOptions): Promise<MergeRequest[]>;
  getMergeRequest(projectId: string, iid: number): Promise<MergeRequest>;
  createMergeRequest(input: CreateMergeRequestInput): Promise<MergeRequest>;
  setDraft(projectId: string, iid: number, draft: boolean): Promise<MergeRequest>;
  updateReviewers(projectId: string, iid: number, reviewerIds: string[]): Promise<MergeRequest>;
  listProjectMembers(projectId: string, query?: string): Promise<ProviderUser[]>;
  approveMergeRequest(projectId: string, iid: number): Promise<void>;
  mergeMergeRequest(projectId: string, iid: number, options?: MergeOptions): Promise<void>;
  listComments(projectId: string, iid: number): Promise<MergeRequestComment[]>;
  addComment(projectId: string, iid: number, body: string): Promise<MergeRequestComment>;
  resolveThread(projectId: string, iid: number, threadId: string, resolved: boolean): Promise<void>;
  getMergeRequestDiffs(projectId: string, iid: number): Promise<MergeRequestDiffFile[]>;
  getCommitHistory(projectId: string, branch?: string, limit?: number): Promise<CommitNode[]>;
  getPipelinesOverview(projectId: string, limit?: number): Promise<ProjectPipelinesOverview>;
  getPipelineJobs(projectId: string, pipelineId: string): Promise<PipelineJob[]>;
  retryPipeline(projectId: string, pipelineId: string): Promise<PipelineRun>;
}

export interface ParsedRemote {
  host: string;
  projectPath: string;
  providerHint?: ProviderType;
}

/**
 * Parses SSH or HTTPS git remote URLs into host + projectPath.
 * Supports:
 * - git@gitlab.com:group/subgroup/repo.git
 * - ssh://git@gitlab.company.com:2222/group/repo.git
 * - https://github.com/owner/repo.git
 */
export function parseRemoteUrl(remoteUrl: string): ParsedRemote | null {
  const trimmed = remoteUrl.trim();
  if (!trimmed) return null;

  let host = '';
  let path = '';

  const scpMatch = trimmed.match(/^(?:[^@]+@)?([^:]+):(.+)$/);
  if (scpMatch && !trimmed.includes('://')) {
    host = scpMatch[1];
    path = scpMatch[2];
  } else {
    try {
      const url = new URL(trimmed);
      host = url.hostname;
      path = url.pathname.replace(/^\/+/, '');
    } catch {
      return null;
    }
  }

  const projectPath = path.replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!host || !projectPath) return null;

  const lowerHost = host.toLowerCase();
  const providerHint: ProviderType | undefined = lowerHost.includes('github')
    ? 'github'
    : lowerHost.includes('gitlab')
      ? 'gitlab'
      : undefined;

  return { host, projectPath, providerHint };
}

/**
 * Classifies an environment or branch name into DEV, UAT, PROD, or other.
 */
export function classifyEnvironmentTier(name: string): EnvironmentTier {
  const n = name.trim().toLowerCase();
  if (!n) return 'other';
  if (/(^|[\/_\-\s])(uat|staging|stage|preprod|pre-prod|rc)([\/_\-\s]|$)/.test(n)) return 'uat';
  if (/(^|[\/_\-\s])(prod|production|live)([\/_\-\s]|$)/.test(n)) return 'prod';
  if (/(^|[\/_\-\s])(dev|develop|development|preview|sandbox|qa)([\/_\-\s]|$)/.test(n)) return 'dev';
  return 'other';
}

/**
 * Resolves a human-friendly version string for a commit SHA using tags or ref name.
 */
export function resolveVersionForSha(
  sha: string,
  ref: string,
  tagsBySha: Record<string, string[]>,
): { version: string; tag?: string } {
  const tags = tagsBySha[sha] ?? [];
  const semverTag = tags.find((t) => /^v?\d+\.\d+/i.test(t)) ?? tags[0];
  if (semverTag) {
    return { version: semverTag, tag: semverTag };
  }
  if (ref && /^v?\d+\.\d+/i.test(ref)) {
    return { version: ref, tag: ref };
  }
  return { version: sha ? sha.slice(0, 8) : ref || 'unknown' };
}

/**
 * Deduplicates and ranks project members by match relevance for typeahead search.
 */
export function rankMemberMatches(users: ProviderUser[], query?: string): ProviderUser[] {
  const unique = new Map<string, ProviderUser>();
  for (const u of users) {
    if (!unique.has(u.id)) unique.set(u.id, u);
  }
  const deduped = Array.from(unique.values());
  const q = query?.trim().toLowerCase() ?? '';
  if (!q) {
    return deduped.sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username));
  }

  const score = (u: ProviderUser): number => {
    const name = u.name.toLowerCase();
    const username = u.username.toLowerCase();
    if (username === q || name === q) return 0;
    if (name.startsWith(q) || username.startsWith(q)) return 1;
    if (name.split(/\s+/).some((part) => part.startsWith(q))) return 2;
    if (name.includes(q) || username.includes(q)) return 3;
    return 4;
  };

  return deduped.sort((a, b) => {
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name) || a.username.localeCompare(b.username);
  });
}
