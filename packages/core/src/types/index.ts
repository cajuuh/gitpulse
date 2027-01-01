export type ProviderType = 'gitlab' | 'github';

export interface AccountConfig {
  id: string;
  name: string;
  provider: ProviderType;
  /** Base URL, e.g. https://gitlab.com, https://gitlab.company.com, or https://api.github.com */
  baseUrl: string;
  token: string;
  username?: string;
}

export interface ProviderUser {
  id: string;
  username: string;
  name: string;
  avatarUrl?: string;
}

export type PipelineStatus = 'pending' | 'running' | 'success' | 'failed' | 'canceled' | 'none';

export type ReviewDecision = 'approved' | 'changes_requested' | 'pending' | 'commented';

export interface MergeRequestReviewer {
  user: ProviderUser;
  decision: ReviewDecision;
}

export type MergeRequestState = 'opened' | 'merged' | 'closed';

export interface MergeRequest {
  /** Composite key: `${accountId}:${projectId}:${iid}` */
  key: string;
  accountId: string;
  provider: ProviderType;
  projectId: string;
  projectName: string;
  /** Numeric MR/PR number */
  iid: number;
  title: string;
  description: string;
  state: MergeRequestState;
  draft: boolean;
  sourceBranch: string;
  targetBranch: string;
  headSha?: string;
  mergeCommitSha?: string;
  webUrl: string;
  author: ProviderUser;
  reviewers: MergeRequestReviewer[];
  approvalsCount: number;
  approvalsRequired: number;
  hasConflicts: boolean;
  unresolvedThreads: number;
  commentCount: number;
  pipelineStatus: PipelineStatus;
  readyToMerge: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MergeRequestComment {
  id: string;
  author: ProviderUser;
  body: string;
  createdAt: string;
  system?: boolean;
  filePath?: string;
  line?: number;
  isBot?: boolean;
  kind?: 'comment' | 'review' | 'inline';
  threadId?: string;
  resolvable?: boolean;
  resolved?: boolean;
  resolvedBy?: ProviderUser;
}

export interface MergeRequestDiffFile {
  oldPath: string;
  newPath: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  diff: string;
}

export interface CreateMergeRequestInput {
  projectId: string;
  sourceBranch: string;
  targetBranch: string;
  title: string;
  description?: string;
  draft?: boolean;
  reviewerIds?: string[];
  labels?: string[];
  squash?: boolean;
  removeSourceBranch?: boolean;
}

export interface CommitNode {
  hash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorAvatarUrl?: string;
  timestamp: number;
  refs: string[];
  message: string;
}

export interface GraphEdge {
  fromRow: number;
  fromLane: number;
  toRow: number;
  toLane: number;
  colorIndex: number;
}

export interface GraphRow {
  commit: CommitNode;
  row: number;
  lane: number;
  colorIndex: number;
  edges: GraphEdge[];
}

export type NotificationType =
  | 'MR_READY_TO_MERGE'
  | 'MR_APPROVED'
  | 'MR_CHANGES_REQUESTED'
  | 'MR_COMMENTED'
  | 'MR_PIPELINE_PASSED'
  | 'MR_PIPELINE_FAILED'
  | 'REVIEW_REQUESTED';

export interface NotificationEvent {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  mrKey: string;
  webUrl: string;
  projectName: string;
  iid: number;
  timestamp: string;
  read: boolean;
}

export interface PipelineJob {
  id: string;
  name: string;
  stage: string;
  status: PipelineStatus;
  durationSec?: number;
  webUrl?: string;
  startedAt?: string;
  finishedAt?: string;
  allowFailure?: boolean;
}

export interface PipelineRun {
  id: string;
  iid?: number;
  accountId: string;
  provider: ProviderType;
  projectId: string;
  ref: string;
  sha: string;
  status: PipelineStatus;
  source?: string;
  name?: string;
  webUrl: string;
  createdAt: string;
  updatedAt: string;
  durationSec?: number;
  actor?: ProviderUser;
  jobs?: PipelineJob[];
}

export type EnvironmentTier = 'dev' | 'uat' | 'prod' | 'other';

export interface EnvironmentDeployment {
  id: string;
  environmentName: string;
  tier: EnvironmentTier;
  status: PipelineStatus;
  version: string;
  tag?: string;
  sha: string;
  ref: string;
  deployedAt: string;
  deployedBy?: ProviderUser;
  pipelineId?: string;
  pipelineUrl?: string;
  externalUrl?: string;
  webUrl?: string;
  source: 'environment' | 'job' | 'branch';
}

export interface ProjectPipelinesOverview {
  accountId: string;
  provider: ProviderType;
  projectId: string;
  projectName: string;
  environments: EnvironmentDeployment[];
  pipelines: PipelineRun[];
  tagsBySha: Record<string, string[]>;
  fetchedAt: string;
}
