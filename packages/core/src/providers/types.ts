import type {
  CommitNode,
  CreateMergeRequestInput,
  MergeRequest,
  MergeRequestComment,
  MergeRequestDiffFile,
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
