import React, { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  GitMerge,
  MessageSquare,
  Plus,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  GraphRow,
  MergeRequest,
  MergeRequestComment,
  ProviderUser,
} from '@gitpulse/core';
import type { GitStatusFile, RepoSnapshot } from '../../main/git.js';

interface RightInspectorProps {
  mode: 'working' | 'commit' | 'mr';
  repo: RepoSnapshot | null;
  selectedCommit: GraphRow | null;
  selectedMR: MergeRequest | null;
  onRefreshRepo: () => void;
  onMRUpdated: (mr: MergeRequest) => void;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  mode,
  repo,
  selectedCommit,
  selectedMR,
  onRefreshRepo,
  onMRUpdated,
}) => {
  const [commitMsg, setCommitMsg] = useState('');
  const [selectedFile, setSelectedFile] = useState<GitStatusFile | null>(null);
  const [diffText, setDiffText] = useState('');

  // MR state
  const [comments, setComments] = useState<MergeRequestComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState<ProviderUser[]>([]);
  const [showTagger, setShowTagger] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode === 'mr' && selectedMR) {
      window.gitpulse
        .listComments(selectedMR.accountId, selectedMR.projectId, selectedMR.iid)
        .then(setComments)
        .catch(() => setComments([]));
      setShowTagger(false);
      setMemberQuery('');
      setMemberResults([]);
    }
  }, [mode, selectedMR?.key]);

  const handleSelectFile = async (f: GitStatusFile) => {
    if (!repo) return;
    setSelectedFile(f);
    const diff = await window.gitpulse.getFileDiff(repo.path, f.path, f.staged);
    setDiffText(diff);
  };

  const handleStageToggle = async (f: GitStatusFile) => {
    if (!repo) return;
    if (f.staged && !f.unstaged) {
      await window.gitpulse.unstageFile(repo.path, f.path);
    } else {
      await window.gitpulse.stageFile(repo.path, f.path);
    }
    onRefreshRepo();
  };

  const handleCommit = async () => {
    if (!repo || !commitMsg.trim()) return;
    await window.gitpulse.commit(repo.path, commitMsg.trim());
    setCommitMsg('');
    setDiffText('');
    setSelectedFile(null);
    onRefreshRepo();
  };

  const searchMembers = async (q: string) => {
    setMemberQuery(q);
    if (!selectedMR) return;
    try {
      const list = await window.gitpulse.listProjectMembers(
        selectedMR.accountId,
        selectedMR.projectId,
        q || undefined,
      );
      setMemberResults(list);
    } catch {
      setMemberResults([]);
    }
  };

  const toggleReviewer = async (user: ProviderUser) => {
    if (!selectedMR) return;
    setBusy(true);
    try {
      const currentIds = selectedMR.reviewers.map((r) => r.user.id);
      const nextIds = currentIds.includes(user.id)
        ? currentIds.filter((id) => id !== user.id)
        : [...currentIds, user.id];
      const updated = await window.gitpulse.updateReviewers(
        selectedMR.accountId,
        selectedMR.projectId,
        selectedMR.iid,
        nextIds,
      );
      onMRUpdated(updated);
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'mr' && selectedMR) {
    return (
      <aside className="inspector" style={{ padding: 14, gap: 12, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {selectedMR.projectName} • !{selectedMR.iid}
            </div>
            <h3 style={{ fontSize: 14, marginTop: 3 }}>{selectedMR.title}</h3>
          </div>
          <button
            className="btn"
            onClick={() => window.gitpulse.openExternal(selectedMR.webUrl)}
            title="Open in browser"
          >
            <ExternalLink size={13} />
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <span
            className={`badge ${
              selectedMR.readyToMerge
                ? 'badge-ready'
                : selectedMR.pipelineStatus === 'failed'
                  ? 'badge-failed'
                  : 'badge-review'
            }`}
          >
            {selectedMR.readyToMerge ? 'Ready to Merge' : 'In Review'}
          </span>
          <span className="badge badge-info">
            CI: {selectedMR.pipelineStatus}
          </span>
          <span className="badge badge-info">
            Approvals: {selectedMR.approvalsCount}/{Math.max(1, selectedMR.approvalsRequired)}
          </span>
        </div>

        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          <code>{selectedMR.sourceBranch}</code> → <code>{selectedMR.targetBranch}</code>
        </div>

        {/* Reviewers & Tagging */}
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
              Reviewers
            </span>
            <button
              className="btn"
              onClick={() => {
                setShowTagger(!showTagger);
                if (!showTagger) void searchMembers('');
              }}
            >
              <UserPlus size={12} /> Tag Reviewer
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {selectedMR.reviewers.length === 0 && (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No reviewers tagged yet.</span>
            )}
            {selectedMR.reviewers.map((r) => (
              <span
                key={r.user.id}
                className={`badge ${r.decision === 'approved' ? 'badge-ready' : r.decision === 'changes_requested' ? 'badge-failed' : 'badge-info'}`}
              >
                @{r.user.username} ({r.decision})
                <X
                  size={11}
                  style={{ cursor: 'pointer' }}
                  onClick={() => void toggleReviewer(r.user)}
                />
              </span>
            ))}
          </div>

          {showTagger && (
            <div style={{ marginTop: 8, background: 'var(--bg-canvas)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
              <input
                className="input"
                placeholder="Search project members..."
                value={memberQuery}
                onChange={(e) => void searchMembers(e.target.value)}
              />
              <div style={{ maxHeight: 130, overflowY: 'auto', marginTop: 6 }}>
                {memberResults.map((u) => {
                  const tagged = selectedMR.reviewers.some((r) => r.user.id === u.id);
                  return (
                    <div
                      key={u.id}
                      onClick={() => void toggleReviewer(u)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '4px 6px',
                        cursor: 'pointer',
                        borderRadius: 4,
                        fontSize: 12,
                      }}
                    >
                      <span>{u.name} (@{u.username})</span>
                      {tagged ? <Check size={13} color="var(--green)" /> : <Plus size={13} />}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn"
            style={{ flex: 1, justifyContent: 'center' }}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await window.gitpulse.approveMR(selectedMR.accountId, selectedMR.projectId, selectedMR.iid);
                const data = await window.gitpulse.pollMRsNow();
                const fresh = data.mergeRequests.find((m) => m.key === selectedMR.key);
                if (fresh) onMRUpdated(fresh);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Check size={13} /> Approve
          </button>
          <button
            className="btn btn-success"
            style={{ flex: 1, justifyContent: 'center' }}
            disabled={busy || !selectedMR.readyToMerge}
            onClick={async () => {
              setBusy(true);
              try {
                await window.gitpulse.mergeMR(selectedMR.accountId, selectedMR.projectId, selectedMR.iid);
                await window.gitpulse.pollMRsNow();
              } finally {
                setBusy(false);
              }
            }}
          >
            <GitMerge size={13} /> Merge
          </button>
        </div>

        {/* Comments */}
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
            <MessageSquare size={11} style={{ marginRight: 4 }} /> Comments ({comments.length})
          </span>
          {comments.map((c) => (
            <div key={c.id} style={{ background: 'var(--bg-canvas)', padding: 8, borderRadius: 6, fontSize: 12 }}>
              <div style={{ fontWeight: 600, color: 'var(--accent)', marginBottom: 3 }}>{c.author.name}</div>
              <div style={{ whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>{c.body}</div>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className="input"
              placeholder="Write a comment..."
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
            />
            <button
              className="btn btn-primary"
              onClick={async () => {
                if (!newComment.trim()) return;
                const added = await window.gitpulse.addComment(
                  selectedMR.accountId,
                  selectedMR.projectId,
                  selectedMR.iid,
                  newComment.trim(),
                );
                setComments((prev) => [...prev, added]);
                setNewComment('');
              }}
            >
              Send
            </button>
          </div>
        </div>
      </aside>
    );
  }

  if (mode === 'commit' && selectedCommit) {
    return (
      <aside className="inspector" style={{ padding: 14, gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Commit {selectedCommit.commit.hash.slice(0, 8)}</div>
        <h3 style={{ fontSize: 14 }}>{selectedCommit.commit.message}</h3>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Author: {selectedCommit.commit.authorName} &lt;{selectedCommit.commit.authorEmail}&gt;
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Parents: {selectedCommit.commit.parents.map((p) => p.slice(0, 7)).join(', ') || 'None (root)'}
        </div>
      </aside>
    );
  }

  // Working Tree Mode
  const staged = repo?.statusFiles.filter((f) => f.staged) ?? [];
  const unstaged = repo?.statusFiles.filter((f) => f.unstaged) ?? [];

  return (
    <aside className="inspector" style={{ padding: 12, gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 12, fontWeight: 700 }}>Working Tree ({repo?.statusFiles.length ?? 0})</span>
        {repo && repo.statusFiles.length > 0 && (
          <button
            className="btn"
            onClick={async () => {
              await window.gitpulse.stageAll(repo.path);
              onRefreshRepo();
            }}
          >
            Stage All
          </button>
        )}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Unstaged ({unstaged.length})</div>
          {unstaged.map((f) => (
            <div
              key={`u-${f.path}`}
              className={`sidebar-item ${selectedFile?.path === f.path ? 'active' : ''}`}
              style={{ paddingLeft: 8, justifyContent: 'space-between' }}
              onClick={() => void handleSelectFile(f)}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.path}</span>
              <button
                className="btn"
                style={{ padding: '1px 6px', fontSize: 11 }}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleStageToggle(f);
                }}
              >
                +
              </button>
            </div>
          ))}
        </div>

        <div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Staged ({staged.length})</div>
          {staged.map((f) => (
            <div
              key={`s-${f.path}`}
              className={`sidebar-item ${selectedFile?.path === f.path ? 'active' : ''}`}
              style={{ paddingLeft: 8, justifyContent: 'space-between' }}
              onClick={() => void handleSelectFile(f)}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.path}</span>
              <button
                className="btn"
                style={{ padding: '1px 6px', fontSize: 11 }}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleStageToggle(f);
                }}
              >
                −
              </button>
            </div>
          ))}
        </div>

        {diffText && (
          <pre
            style={{
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border)',
              borderRadius: 6,
              padding: 8,
              fontSize: 11,
              fontFamily: 'monospace',
              overflowX: 'auto',
              maxHeight: 220,
              userSelect: 'text',
            }}
          >
            {diffText}
          </pre>
        )}
      </div>

      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <textarea
          className="textarea"
          rows={3}
          placeholder="Commit message..."
          value={commitMsg}
          onChange={(e) => setCommitMsg(e.target.value)}
        />
        <button
          className="btn btn-primary"
          style={{ justifyContent: 'center' }}
          disabled={!commitMsg.trim() || staged.length === 0}
          onClick={() => void handleCommit()}
        >
          Commit ({staged.length} staged)
        </button>
      </div>
    </aside>
  );
};
