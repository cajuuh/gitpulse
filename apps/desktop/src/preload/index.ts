import { contextBridge, ipcRenderer, webFrame } from 'electron';
import type {
  AccountConfig,
  CreateMergeRequestInput,
  MergeRequest,
  MergeRequestComment,
  NotificationEvent,
  PipelineJob,
  PipelineRun,
  ProjectPipelinesOverview,
  ProviderUser,
} from '@gitpulse/core';
import type { RepoSnapshot } from '../main/git.js';
import type { AppConfig } from '../main/store.js';

export interface GitPulseBridge {
  getConfig: () => Promise<AppConfig>;
  setConfig: (cfg: AppConfig) => Promise<AppConfig>;
  listAccounts: () => Promise<AccountConfig[]>;
  saveAccounts: (accounts: AccountConfig[]) => Promise<AccountConfig[]>;
  pickRepo: () => Promise<string | null>;
  getRepoSnapshot: (repoPath: string) => Promise<RepoSnapshot>;
  getFileDiff: (repoPath: string, filePath: string, staged: boolean) => Promise<string>;
  stageFile: (repoPath: string, filePath: string) => Promise<void>;
  unstageFile: (repoPath: string, filePath: string) => Promise<void>;
  stageAll: (repoPath: string) => Promise<void>;
  commit: (repoPath: string, message: string) => Promise<void>;
  checkoutBranch: (repoPath: string, branch: string) => Promise<void>;
  createBranch: (repoPath: string, branch: string) => Promise<void>;
  pull: (repoPath: string) => Promise<string>;
  push: (repoPath: string, branch?: string) => Promise<string>;
  stashSave: (repoPath: string, message?: string) => Promise<void>;
  stashPop: (repoPath: string) => Promise<void>;
  listCachedMRs: () => Promise<{ mergeRequests: MergeRequest[]; notifications: NotificationEvent[] }>;
  pollMRsNow: () => Promise<{ mergeRequests: MergeRequest[]; notifications: NotificationEvent[] }>;
  createMR: (accountId: string, input: CreateMergeRequestInput) => Promise<MergeRequest>;
  setMRDraft: (accountId: string, projectId: string, iid: number, draft: boolean) => Promise<MergeRequest>;
  updateReviewers: (accountId: string, projectId: string, iid: number, reviewerIds: string[]) => Promise<MergeRequest>;
  listProjectMembers: (accountId: string, projectId: string, query?: string) => Promise<ProviderUser[]>;
  approveMR: (accountId: string, projectId: string, iid: number) => Promise<void>;
  mergeMR: (accountId: string, projectId: string, iid: number) => Promise<void>;
  listComments: (accountId: string, projectId: string, iid: number) => Promise<MergeRequestComment[]>;
  addComment: (accountId: string, projectId: string, iid: number, body: string) => Promise<MergeRequestComment>;
  resolveThread: (
    accountId: string,
    projectId: string,
    iid: number,
    threadId: string,
    resolved: boolean,
  ) => Promise<void>;
  markAllNotificationsRead: () => Promise<NotificationEvent[]>;
  getPipelinesOverview: (accountId: string, projectId: string, limit?: number) => Promise<ProjectPipelinesOverview>;
  getPipelineJobs: (accountId: string, projectId: string, pipelineId: string) => Promise<PipelineJob[]>;
  retryPipeline: (accountId: string, projectId: string, pipelineId: string) => Promise<PipelineRun>;
  openExternal: (url: string) => Promise<void>;
  copyText: (text: string) => Promise<void>;
  setZoomFactor: (factor: number) => void;
  onMRsUpdated: (cb: (data: { mergeRequests: MergeRequest[]; notifications: NotificationEvent[] }) => void) => () => void;
}

const bridge: GitPulseBridge = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  saveAccounts: (accounts) => ipcRenderer.invoke('accounts:save', accounts),
  pickRepo: () => ipcRenderer.invoke('repo:pick'),
  getRepoSnapshot: (repoPath) => ipcRenderer.invoke('repo:snapshot', repoPath),
  getFileDiff: (repoPath, filePath, staged) => ipcRenderer.invoke('repo:diff', repoPath, filePath, staged),
  stageFile: (repoPath, filePath) => ipcRenderer.invoke('repo:stage', repoPath, filePath),
  unstageFile: (repoPath, filePath) => ipcRenderer.invoke('repo:unstage', repoPath, filePath),
  stageAll: (repoPath) => ipcRenderer.invoke('repo:stageAll', repoPath),
  commit: (repoPath, message) => ipcRenderer.invoke('repo:commit', repoPath, message),
  checkoutBranch: (repoPath, branch) => ipcRenderer.invoke('repo:checkout', repoPath, branch),
  createBranch: (repoPath, branch) => ipcRenderer.invoke('repo:createBranch', repoPath, branch),
  pull: (repoPath) => ipcRenderer.invoke('repo:pull', repoPath),
  push: (repoPath, branch) => ipcRenderer.invoke('repo:push', repoPath, branch),
  stashSave: (repoPath, message) => ipcRenderer.invoke('repo:stashSave', repoPath, message),
  stashPop: (repoPath) => ipcRenderer.invoke('repo:stashPop', repoPath),
  listCachedMRs: () => ipcRenderer.invoke('mr:listCached'),
  pollMRsNow: () => ipcRenderer.invoke('mr:pollNow'),
  createMR: (accountId, input) => ipcRenderer.invoke('mr:create', accountId, input),
  setMRDraft: (accountId, projectId, iid, draft) =>
    ipcRenderer.invoke('mr:setDraft', accountId, projectId, iid, draft),
  updateReviewers: (accountId, projectId, iid, reviewerIds) =>
    ipcRenderer.invoke('mr:updateReviewers', accountId, projectId, iid, reviewerIds),
  listProjectMembers: (accountId, projectId, query) =>
    ipcRenderer.invoke('mr:members', accountId, projectId, query),
  approveMR: (accountId, projectId, iid) => ipcRenderer.invoke('mr:approve', accountId, projectId, iid),
  mergeMR: (accountId, projectId, iid) => ipcRenderer.invoke('mr:merge', accountId, projectId, iid),
  listComments: (accountId, projectId, iid) => ipcRenderer.invoke('mr:comments', accountId, projectId, iid),
  addComment: (accountId, projectId, iid, body) => ipcRenderer.invoke('mr:addComment', accountId, projectId, iid, body),
  resolveThread: (accountId, projectId, iid, threadId, resolved) =>
    ipcRenderer.invoke('mr:resolveThread', accountId, projectId, iid, threadId, resolved),
  markAllNotificationsRead: () => ipcRenderer.invoke('notifications:markAllRead'),
  getPipelinesOverview: (accountId, projectId, limit) =>
    ipcRenderer.invoke('pipelines:overview', accountId, projectId, limit),
  getPipelineJobs: (accountId, projectId, pipelineId) =>
    ipcRenderer.invoke('pipelines:jobs', accountId, projectId, pipelineId),
  retryPipeline: (accountId, projectId, pipelineId) =>
    ipcRenderer.invoke('pipelines:retry', accountId, projectId, pipelineId),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  copyText: (text) => ipcRenderer.invoke('clipboard:writeText', text),
  setZoomFactor: (factor) => {
    const clamped = Math.min(1.75, Math.max(0.85, Number(factor) || 1.1));
    webFrame.setZoomFactor(clamped);
  },
  onMRsUpdated: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, data: { mergeRequests: MergeRequest[]; notifications: NotificationEvent[] }) =>
      cb(data);
    ipcRenderer.on('gitpulse:mrs-updated', handler);
    return () => ipcRenderer.removeListener('gitpulse:mrs-updated', handler);
  },
};

contextBridge.exposeInMainWorld('gitpulse', bridge);
