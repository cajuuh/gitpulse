import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { promisify } from 'node:util';
import { buildCommitGraph, type CommitNode, type GraphRow } from '@gitpulse/core';

const execFileAsync = promisify(execFile);

export interface GitStatusFile {
  path: string;
  staged: boolean;
  unstaged: boolean;
  status: 'M' | 'A' | 'D' | 'R' | '?';
}

export interface GitStashItem {
  index: string;
  message: string;
}

export interface RepoSnapshot {
  path: string;
  name: string;
  currentBranch: string;
  remoteUrl: string;
  localBranches: string[];
  remoteBranches: string[];
  tags: string[];
  stashes: GitStashItem[];
  statusFiles: GitStatusFile[];
  graphRows: GraphRow[];
}

async function runGit(repoPath: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd: repoPath,
    maxBuffer: 15 * 1024 * 1024,
  });
  return stdout;
}

export async function getRepoSnapshot(repoPath: string, commitLimit = 200): Promise<RepoSnapshot> {
  const [branchOut, remoteOut, branchesOut, tagsOut, stashOut, statusOut, logOut] = await Promise.all([
    runGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => 'HEAD'),
    runGit(repoPath, ['remote', 'get-url', 'origin']).catch(() => ''),
    runGit(repoPath, ['branch', '-a', '--format=%(refname:short)']).catch(() => ''),
    runGit(repoPath, ['tag', '--sort=-creatordate']).catch(() => ''),
    runGit(repoPath, ['stash', 'list', '--format=%gd%x00%gs']).catch(() => ''),
    runGit(repoPath, ['status', '--porcelain=v1', '-z']).catch(() => ''),
    runGit(repoPath, [
      'log',
      `--max-count=${commitLimit}`,
      '--topo-order',
      '--parents',
      '--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%D%x00%s%x1e',
    ]).catch(() => ''),
  ]);

  const allBranches = branchesOut
    .split('\n')
    .map((b) => b.trim())
    .filter(Boolean);
  const localBranches = allBranches.filter((b) => !b.startsWith('origin/') && b !== 'origin');
  const remoteBranches = allBranches.filter((b) => b.startsWith('origin/') && !b.includes('->'));

  const tags = tagsOut
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 50);

  const stashes: GitStashItem[] = stashOut
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [index, message] = line.split('\0');
      return { index: index ?? 'stash@{0}', message: message ?? '' };
    });

  const statusFiles: GitStatusFile[] = [];
  const entries = statusOut.split('\0').filter(Boolean);
  for (const entry of entries) {
    if (entry.length < 4) continue;
    const x = entry[0];
    const y = entry[1];
    const filePath = entry.slice(3);
    if (x === '?' && y === '?') {
      statusFiles.push({ path: filePath, staged: false, unstaged: true, status: '?' });
      continue;
    }
    const staged = x !== ' ' && x !== '?';
    const unstaged = y !== ' ' && y !== '?';
    const code = (staged ? x : y) as GitStatusFile['status'];
    statusFiles.push({
      path: filePath,
      staged,
      unstaged,
      status: ['M', 'A', 'D', 'R'].includes(code) ? code : 'M',
    });
  }

  const commits: CommitNode[] = logOut
    .split('\x1e')
    .map((rec) => rec.trim())
    .filter(Boolean)
    .map((rec) => {
      const [hash, parentsRaw, authorName, authorEmail, tsRaw, refsRaw, message] = rec.split('\0');
      const email = (authorEmail ?? '').trim().toLowerCase();
      const gravatarHash = email ? createHash('md5').update(email).digest('hex') : '';
      return {
        hash: hash ?? '',
        parents: parentsRaw ? parentsRaw.split(' ').filter(Boolean) : [],
        authorName: authorName ?? '',
        authorEmail: authorEmail ?? '',
        authorAvatarUrl: gravatarHash ? `https://www.gravatar.com/avatar/${gravatarHash}?s=48&d=404` : undefined,
        timestamp: Number(tsRaw ?? 0),
        refs: refsRaw
          ? refsRaw
              .split(',')
              .map((r) => r.trim())
              .filter(Boolean)
          : [],
        message: message ?? '',
      };
    });

  return {
    path: repoPath,
    name: basename(repoPath),
    currentBranch: branchOut.trim(),
    remoteUrl: remoteOut.trim(),
    localBranches,
    remoteBranches,
    tags,
    stashes,
    statusFiles,
    graphRows: buildCommitGraph(commits),
  };
}

export async function getFileDiff(repoPath: string, filePath: string, staged: boolean): Promise<string> {
  const args = staged ? ['diff', '--cached', '--', filePath] : ['diff', '--', filePath];
  const diff = await runGit(repoPath, args).catch(() => '');
  if (diff) return diff;
  // Untracked file fallback
  return runGit(repoPath, ['diff', '--no-index', '/dev/null', filePath]).catch((e: unknown) => {
    const err = e as { stdout?: string };
    return err.stdout ?? '';
  });
}

export async function stageFile(repoPath: string, filePath: string): Promise<void> {
  await runGit(repoPath, ['add', '--', filePath]);
}

export async function unstageFile(repoPath: string, filePath: string): Promise<void> {
  await runGit(repoPath, ['restore', '--staged', '--', filePath]);
}

export async function stageAll(repoPath: string): Promise<void> {
  await runGit(repoPath, ['add', '-A']);
}

export async function commitChanges(repoPath: string, message: string): Promise<void> {
  await runGit(repoPath, ['commit', '-m', message]);
}

export async function checkoutBranch(repoPath: string, branch: string): Promise<void> {
  await runGit(repoPath, ['checkout', branch]);
}

export async function createBranch(repoPath: string, branch: string): Promise<void> {
  await runGit(repoPath, ['checkout', '-b', branch]);
}

export async function pullRepo(repoPath: string): Promise<string> {
  return runGit(repoPath, ['pull']);
}

export async function pushRepo(repoPath: string, branch?: string): Promise<string> {
  const args = branch ? ['push', '-u', 'origin', branch] : ['push'];
  return runGit(repoPath, args);
}

export async function stashSave(repoPath: string, message?: string): Promise<void> {
  const args = message ? ['stash', 'push', '-m', message] : ['stash', 'push'];
  await runGit(repoPath, args);
}

export async function stashPop(repoPath: string): Promise<void> {
  await runGit(repoPath, ['stash', 'pop']);
}
