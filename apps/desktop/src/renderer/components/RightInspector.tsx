import React, { useEffect, useRef, useState } from 'react';
import { Icon, ProviderIcon } from './Icon.js';
import { MarkdownBody } from './MarkdownBody.js';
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
  mergeRequests?: MergeRequest[];
  onSelectMR?: (mr: MergeRequest) => void;
  onRefreshRepo: () => void;
  onMRUpdated: (mr: MergeRequest) => void;
  className?: string;
  style?: React.CSSProperties;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  mode,
  repo,
  selectedCommit,
  selectedMR,
  mergeRequests = [],
  onSelectMR,
  onRefreshRepo,
  onMRUpdated,
  className = '',
  style,
}) => {
  const [commitMsg, setCommitMsg] = useState('');
  const [selectedFile, setSelectedFile] = useState<GitStatusFile | null>(null);
  const [diffText, setDiffText] = useState('');

  // MR state
  const [comments, setComments] = useState<MergeRequestComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentsSort, setCommentsSort] = useState<'oldest' | 'newest'>(() => {
    try {
      return localStorage.getItem('gitpulse.commentsSort') === 'newest' ? 'newest' : 'oldest';
    } catch {
      return 'oldest';
    }
  });
  const [newComment, setNewComment] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState<ProviderUser[]>([]);
  const [showTagger, setShowTagger] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resolvingThreadId, setResolvingThreadId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const memberSearchSeqRef = useRef(0);
  const memberSearchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (memberSearchTimerRef.current !== null) {
        window.clearTimeout(memberSearchTimerRef.current);
      }
    };
  }, []);

  const fetchComments = async (mr: MergeRequest, isCancelled?: () => boolean) => {
    setCommentsLoading(true);
    setCommentsError(null);
    try {
      const list = await window.gitpulse.listComments(mr.accountId, mr.projectId, mr.iid);
      if (!isCancelled?.()) setComments(list);
    } catch (err) {
      if (!isCancelled?.()) {
        setComments([]);
        setCommentsError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!isCancelled?.()) setCommentsLoading(false);
    }
  };

  useEffect(() => {
    setComments([]);
    setCommentsError(null);
  }, [selectedMR?.key]);

  useEffect(() => {
    setCopiedLink(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }

    if (mode === 'mr' && selectedMR) {
      let cancelled = false;
      setActionError(null);
      void fetchComments(selectedMR, () => cancelled);
      setShowTagger(false);
      setMemberQuery('');
      setMemberResults([]);
      return () => {
        cancelled = true;
      };
    }
  }, [mode, selectedMR?.key, selectedMR?.commentCount, selectedMR?.updatedAt]);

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

  const searchMembers = (q: string) => {
    setMemberQuery(q);
    if (memberSearchTimerRef.current !== null) {
      window.clearTimeout(memberSearchTimerRef.current);
      memberSearchTimerRef.current = null;
    }
    if (!selectedMR) return;
    const mr = selectedMR;
    const seq = ++memberSearchSeqRef.current;
    const trimmed = q.trim();
    const run = async () => {
      try {
        const list = await window.gitpulse.listProjectMembers(
          mr.accountId,
          mr.projectId,
          trimmed || undefined,
        );
        if (memberSearchSeqRef.current === seq) {
          setMemberResults(list);
        }
      } catch {
        if (memberSearchSeqRef.current === seq) {
          setMemberResults([]);
        }
      }
    };
    if (!trimmed) {
      void run();
    } else {
      memberSearchTimerRef.current = window.setTimeout(() => {
        memberSearchTimerRef.current = null;
        void run();
      }, 180);
    }
  };

  const toggleReviewer = async (user: ProviderUser) => {
    if (!selectedMR) return;
    setBusy(true);
    try {
      const currentIds = selectedMR.reviewers.map((r) => r.user.id);
      const isAdding = !currentIds.includes(user.id);
      const nextIds = isAdding
        ? [...currentIds, user.id]
        : currentIds.filter((id) => id !== user.id);
      const updated = await window.gitpulse.updateReviewers(
        selectedMR.accountId,
        selectedMR.projectId,
        selectedMR.iid,
        nextIds,
      );
      onMRUpdated(updated);
      if (isAdding) {
        setShowTagger(false);
        setMemberQuery('');
        setMemberResults([]);
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleDraft = async (nextDraft: boolean) => {
    if (!selectedMR) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await window.gitpulse.setMRDraft(
        selectedMR.accountId,
        selectedMR.projectId,
        selectedMR.iid,
        nextDraft,
      );
      onMRUpdated(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyMRLink = async () => {
    if (!selectedMR?.webUrl) return;
    try {
      if (window.gitpulse.copyText) {
        await window.gitpulse.copyText(selectedMR.webUrl);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(selectedMR.webUrl);
      }
      setCopiedLink(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedLink(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setActionError('Failed to copy MR link to clipboard.');
    }
  };

  const handleToggleResolveThread = async (threadId: string, nextResolved: boolean) => {
    if (!selectedMR) return;
    setResolvingThreadId(threadId);
    setActionError(null);
    const prevComments = comments;
    setComments((prev) =>
      prev.map((c) => (c.threadId === threadId ? { ...c, resolved: nextResolved } : c)),
    );
    try {
      await window.gitpulse.resolveThread(
        selectedMR.accountId,
        selectedMR.projectId,
        selectedMR.iid,
        threadId,
        nextResolved,
      );
      const data = await window.gitpulse.pollMRsNow();
      const fresh = data.mergeRequests.find((m) => m.key === selectedMR.key);
      if (fresh) onMRUpdated(fresh);
    } catch (err) {
      setComments(prevComments);
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setResolvingThreadId(null);
    }
  };

  if (mode === 'mr' && selectedMR) {
    const pipelineBadgeClass =
      selectedMR.pipelineStatus === 'success'
        ? 'badge-ready'
        : selectedMR.pipelineStatus === 'failed'
          ? 'badge-failed'
          : 'badge-review';

    return (
      <aside
        className={`inspector ${className}`.trim()}
        style={{ display: 'flex', flexDirection: 'column', minHeight: 0, ...style }}
      >
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div className="section-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                <ProviderIcon provider={selectedMR.provider} size={13} />
                <span>Merge Request #{selectedMR.iid} • {selectedMR.projectName}</span>
                {selectedMR.draft && (
                  <span className="badge badge-review" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Icon name="git-pull-request-draft" size={10} /> Draft
                  </span>
                )}
              </div>
              <h3 style={{ fontSize: 15, fontWeight: 700, marginTop: 4, lineHeight: 1.3 }}>
                {selectedMR.title}
              </h3>
              <div
                className="mono"
                style={{
                  marginTop: 6,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '2px 8px',
                  borderRadius: 5,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 11,
                  color: 'var(--text-secondary)',
                }}
              >
                <span style={{ color: 'var(--accent)' }}>{selectedMR.sourceBranch}</span>
                <span>→</span>
                <span>{selectedMR.targetBranch}</span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              <button
                className={`btn btn-icon ${copiedLink ? 'btn-success' : ''}`}
                onClick={() => void handleCopyMRLink()}
                title={copiedLink ? 'Link copied!' : 'Copy MR link'}
                aria-label={copiedLink ? 'MR link copied' : 'Copy MR link'}
              >
                <Icon name={copiedLink ? 'check' : 'copy'} size={13} />
              </button>
              <button
                className="btn btn-icon"
                onClick={() => window.gitpulse.openExternal(selectedMR.webUrl)}
                title="Open in browser"
                aria-label="Open MR in browser"
              >
                <Icon name="external-link" size={13} />
              </button>
            </div>
          </div>

          {/* Pipeline & Approvals Status Card */}
          <div className="inspector-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className={`badge ${pipelineBadgeClass}`} style={{ padding: '2px 8px', fontSize: 11 }}>
                {selectedMR.pipelineStatus === 'success' ? (
                  <Icon name="circle-check" size={12} />
                ) : selectedMR.pipelineStatus === 'failed' ? (
                  <Icon name="circle-x" size={12} />
                ) : (
                  <Icon name="clock" size={12} />
                )}
                Pipeline: {selectedMR.pipelineStatus === 'success' ? 'Passed' : selectedMR.pipelineStatus}
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>
                Approvals:{' '}
                <strong className="mono" style={{ color: 'var(--text-primary)' }}>
                  {selectedMR.approvalsCount} / {Math.max(1, selectedMR.approvalsRequired)}
                </strong>
              </span>
            </div>
            {(() => {
              const approvers = selectedMR.reviewers.filter((r) => r.decision === 'approved');
              if (approvers.length === 0) return null;
              return (
                <div
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    paddingTop: 6,
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Icon name="check" size={12} style={{ color: 'var(--green)' }} />
                  <span>Approved by</span>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {approvers.map((a) => a.user.name || `@${a.user.username}`).join(', ')}
                  </strong>
                </div>
              );
            })()}
            {selectedMR.state === 'opened' && (
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 8,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {selectedMR.draft ? 'This MR is currently a draft.' : 'Ready for review'}
                </span>
                <button
                  className={selectedMR.draft ? 'btn btn-primary' : 'btn'}
                  style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
                  disabled={busy}
                  onClick={() => void toggleDraft(!selectedMR.draft)}
                >
                  <Icon name={selectedMR.draft ? 'git-pull-request' : 'git-pull-request-draft'} size={12} />
                  {selectedMR.draft ? 'Ready for Review' : 'Move to Draft'}
                </button>
              </div>
            )}
            {actionError && (
              <div style={{ fontSize: 11.5, color: 'var(--red)', borderTop: '1px solid var(--border-subtle)', paddingTop: 6 }}>
                {actionError}
              </div>
            )}
          </div>

          {/* Reviewers & Tagging */}
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span className="section-label">Reviewers ({selectedMR.reviewers.length})</span>
              <button
                className={`btn ${showTagger ? 'btn-primary' : ''}`}
                style={{ padding: '2px 8px', fontSize: 11 }}
                aria-expanded={showTagger}
                onClick={() => {
                  setShowTagger(!showTagger);
                  if (!showTagger) void searchMembers('');
                }}
              >
                <Icon name="user-plus" size={12} />
                <span>Tag Reviewer</span>
                {showTagger ? <Icon name="chevron-up" size={12} /> : <Icon name="chevron-down" size={12} />}
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {selectedMR.reviewers.length === 0 && (
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No reviewers tagged yet.</span>
              )}
              {selectedMR.reviewers.map((r) => {
                const initials = r.user.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() ?? '')
                  .join('');
                const decisionBadge =
                  r.decision === 'approved'
                    ? 'badge-ready'
                    : r.decision === 'changes_requested'
                      ? 'badge-failed'
                      : 'badge-info';
                const decisionText =
                  r.decision === 'approved'
                    ? 'Approved'
                    : r.decision === 'changes_requested'
                      ? 'Changes'
                      : 'Pending';

                return (
                  <div
                    key={r.user.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '4px 6px',
                      borderRadius: 5,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      {r.user.avatarUrl ? (
                        <img
                          src={r.user.avatarUrl}
                          alt={r.user.name}
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 99,
                            objectFit: 'cover',
                            border: '1px solid var(--border)',
                            flexShrink: 0,
                          }}
                        />
                      ) : (
                        <span
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 99,
                            background: 'hsl(var(--primary) / 0.16)',
                            color: 'var(--accent)',
                            border: '1px solid hsl(var(--primary) / 0.35)',
                            fontSize: 10,
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {initials || '@'}
                        </span>
                      )}
                      <span style={{ fontSize: 12, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.user.name}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                      <span className={`badge ${decisionBadge}`}>
                        {r.decision === 'approved' && <Icon name="check" size={10} />}
                        {decisionText}
                      </span>
                      <span
                        title="Remove reviewer"
                        style={{ display: 'inline-flex', cursor: 'pointer', color: 'var(--text-muted)' }}
                        onClick={() => void toggleReviewer(r.user)}
                      >
                        <Icon name="x" size={12} />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {showTagger && (
              <div style={{ marginTop: 8, background: 'var(--bg-canvas)', padding: 8, borderRadius: 6, border: '1px solid hsl(var(--primary) / 0.45)' }}>
                <input
                  className="input"
                  autoFocus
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
                        {tagged ? <Icon name="check" size={13} style={{ color: 'var(--green)' }} /> : <Icon name="plus" size={13} />}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Comments & Discussion Threads */}
          {(() => {
            interface CommentThread {
              id: string;
              threadId?: string;
              resolvable: boolean;
              resolved?: boolean;
              filePath?: string;
              line?: number;
              comments: MergeRequestComment[];
            }

            const threads: CommentThread[] = [];
            const threadById = new Map<string, CommentThread>();
            for (const c of comments) {
              if (c.threadId) {
                let existing = threadById.get(c.threadId);
                if (!existing) {
                  existing = {
                    id: `thread-${c.threadId}`,
                    threadId: c.threadId,
                    resolvable: Boolean(c.resolvable),
                    resolved: c.resolved,
                    filePath: c.filePath,
                    line: c.line,
                    comments: [],
                  };
                  threadById.set(c.threadId, existing);
                  threads.push(existing);
                } else {
                  if (c.resolvable) existing.resolvable = true;
                  if (typeof c.resolved === 'boolean') existing.resolved = c.resolved;
                  if (!existing.filePath && c.filePath) {
                    existing.filePath = c.filePath;
                    existing.line = c.line;
                  }
                }
                existing.comments.push(c);
              } else {
                threads.push({
                  id: `single-${c.id}`,
                  resolvable: false,
                  resolved: c.resolved,
                  filePath: c.filePath,
                  line: c.line,
                  comments: [c],
                });
              }
            }

            const botCount = comments.filter((c) => c.isBot).length;
            const unresolvedCount = threads.filter((t) => t.resolvable && t.resolved === false).length;
            const resolvedCount = threads.filter((t) => t.resolvable && t.resolved === true).length;
            const orderedThreads =
              commentsSort === 'newest'
                ? [...threads].sort((a, b) => {
                    const latestA = Math.max(...a.comments.map((c) => Date.parse(c.createdAt) || 0));
                    const latestB = Math.max(...b.comments.map((c) => Date.parse(c.createdAt) || 0));
                    return latestB - latestA;
                  })
                : threads;
            const formatCommentTime = (iso: string) => {
              const ms = Date.now() - new Date(iso).getTime();
              if (Number.isNaN(ms)) return '';
              const mins = Math.floor(ms / 60000);
              if (mins < 1) return 'just now';
              if (mins < 60) return `${mins}m ago`;
              const hours = Math.floor(mins / 60);
              if (hours < 24) return `${hours}h ago`;
              const days = Math.floor(hours / 24);
              if (days < 7) return `${days}d ago`;
              return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
            };

            return (
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                  <span className="section-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Icon name="message" size={11} /> Comments ({comments.length})
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '1px 5px', fontSize: 10, height: 18, marginLeft: 2 }}
                      disabled={commentsLoading}
                      onClick={() => selectedMR && void fetchComments(selectedMR)}
                      title="Refresh comments"
                    >
                      <Icon name="refresh" size={10} className={commentsLoading ? 'spin-icon-ccw' : ''} />
                    </button>
                    <button
                      type="button"
                      className={`btn ${commentsSort === 'newest' ? 'btn-primary' : ''}`}
                      style={{ padding: '1px 6px', fontSize: 10, height: 18, gap: 3 }}
                      onClick={() => {
                        const next = commentsSort === 'newest' ? 'oldest' : 'newest';
                        setCommentsSort(next);
                        try {
                          localStorage.setItem('gitpulse.commentsSort', next);
                        } catch {
                          // ignore storage errors
                        }
                      }}
                      title={
                        commentsSort === 'newest'
                          ? 'Showing newest comments first — click for oldest first'
                          : 'Showing oldest comments first — click for newest first'
                      }
                    >
                      <Icon name={commentsSort === 'newest' ? 'chevron-down' : 'chevron-up'} size={10} />
                      <span>{commentsSort === 'newest' ? 'Newest' : 'Oldest'}</span>
                    </button>
                  </span>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {botCount > 0 && (
                      <span className="badge badge-review" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Icon name="robot" size={10} /> {botCount} AI/Bot
                      </span>
                    )}
                    {unresolvedCount > 0 && (
                      <span className="badge badge-failed">
                        {unresolvedCount} Unresolved
                      </span>
                    )}
                    {resolvedCount > 0 && (
                      <span className="badge badge-ready">
                        {resolvedCount} Resolved
                      </span>
                    )}
                  </div>
                </div>
                {commentsLoading ? (
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Loading comments...</div>
                ) : commentsError ? (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--danger, #f87171)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span>Failed to load comments: {commentsError}</span>
                    <button
                      type="button"
                      className="btn"
                      style={{ fontSize: 11, padding: '2px 8px', flexShrink: 0 }}
                      onClick={() => selectedMR && void fetchComments(selectedMR)}
                    >
                      Retry
                    </button>
                  </div>
                ) : orderedThreads.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>No comments yet.</div>
                ) : (
                  orderedThreads.map((thread) => {
                    const isResolved = thread.resolved === true;
                    const isResolving = Boolean(thread.threadId && resolvingThreadId === thread.threadId);
                    return (
                      <div
                        key={thread.id}
                        className="inspector-card"
                        style={{
                          padding: 8,
                          fontSize: 12,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                          opacity: isResolved ? 0.8 : 1,
                        }}
                      >
                        {(thread.filePath || (thread.resolvable && thread.threadId)) && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 6,
                              flexWrap: 'wrap',
                              paddingBottom: 6,
                              borderBottom: '1px solid var(--border-subtle)',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flex: 1 }}>
                              {thread.filePath ? (
                                <span
                                  className="mono"
                                  style={{
                                    fontSize: 10.5,
                                    color: 'var(--text-secondary)',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={`${thread.filePath}${thread.line ? `:${thread.line}` : ''}`}
                                >
                                  <Icon name="file" size={10} style={{ marginRight: 4 }} />
                                  {thread.filePath}
                                  {thread.line ? `:${thread.line}` : ''}
                                </span>
                              ) : (
                                <span className="section-label" style={{ fontSize: 9.5 }}>
                                  Thread
                                </span>
                              )}
                            </div>
                            {thread.resolvable && thread.threadId && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                                {isResolved ? (
                                  <span className="badge badge-ready" style={{ fontSize: 9.5, padding: '0 5px' }}>
                                    <Icon name="circle-check" size={10} /> Resolved
                                  </span>
                                ) : (
                                  <span className="badge badge-failed" style={{ fontSize: 9.5, padding: '0 5px' }}>
                                    Unresolved
                                  </span>
                                )}
                                <button
                                  type="button"
                                  className={`btn ${isResolved ? '' : 'btn-success'}`}
                                  style={{ padding: '1px 7px', fontSize: 10.5, height: 22 }}
                                  disabled={isResolving}
                                  onClick={() => void handleToggleResolveThread(thread.threadId!, !isResolved)}
                                  title={isResolved ? 'Reopen / unresolve this thread' : 'Mark this thread as resolved'}
                                >
                                  <Icon name={isResolved ? 'circle-x' : 'circle-check'} size={11} />
                                  <span>
                                    {isResolving
                                      ? isResolved
                                        ? 'Reopening...'
                                        : 'Resolving...'
                                      : isResolved
                                        ? 'Unresolve'
                                        : 'Resolve'}
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        {thread.comments.map((c, idx) => (
                          <div
                            key={c.id}
                            style={
                              idx > 0
                                ? { borderTop: '1px solid var(--border-subtle)', paddingTop: 7 }
                                : undefined
                            }
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 4 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 600, color: c.isBot ? 'var(--purple)' : 'var(--accent)', fontSize: 11.5 }}>
                                  {c.author.name}
                                </span>
                                {c.isBot && (
                                  <span className="badge badge-review" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 9.5, padding: '0 4px' }}>
                                    <Icon name="robot" size={9} /> AI
                                  </span>
                                )}
                                {c.kind === 'review' && (
                                  <span className="badge" style={{ fontSize: 9.5, padding: '0 4px', background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
                                    Review
                                  </span>
                                )}
                              </div>
                              <span
                                style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}
                                title={new Date(c.createdAt).toLocaleString()}
                              >
                                {formatCommentTime(c.createdAt)}
                              </span>
                            </div>
                            <MarkdownBody content={c.body} baseUrl={selectedMR.webUrl} collapsible />
                          </div>
                        ))}
                      </div>
                    );
                  })
                )}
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
            );
          })()}
        </div>

        {/* Sticky Bottom MR Actions */}
        <div
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--border-subtle)',
            background: 'var(--bg-panel)',
            display: 'flex',
            gap: 8,
          }}
        >
          <button
            className="btn"
            style={{ flex: 1, justifyContent: 'center', height: 32 }}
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
            <Icon name="check" size={13} /> Approve
          </button>
          <button
            className="btn btn-cta-success"
            style={{ flex: 1, justifyContent: 'center', height: 32 }}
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
            <Icon name="git-merge" size={13} /> Merge MR #{selectedMR.iid}
          </button>
        </div>
      </aside>
    );
  }

  if (mode === 'commit' && selectedCommit) {
    const hash = selectedCommit.commit.hash;
    const cleanRefs = selectedCommit.commit.refs.map((r) =>
      r.replace(/^HEAD -> /, '').replace(/^origin\//, ''),
    );
    const mergeBranchFromMsg = (msg: string) =>
      (
        msg.match(/^Merge branch '([^']+)'/) ??
        msg.match(/^Merge pull request #\d+ from [^/]+\/(\S+)/)
      )?.[1];

    const directBranch = mergeBranchFromMsg(selectedCommit.commit.message);
    const parentMergeBranch = repo?.graphRows
      .filter((r) => r.commit.parents.length >= 2 && r.commit.parents[1] === hash)
      .map((r) => mergeBranchFromMsg(r.commit.message))
      .find(Boolean);

    const linkedMR =
      mergeRequests.find(
        (m) => m.headSha === hash || m.mergeCommitSha === hash,
      ) ??
      mergeRequests.find((m) => cleanRefs.includes(m.sourceBranch)) ??
      mergeRequests.find(
        (m) => m.sourceBranch === directBranch || m.sourceBranch === parentMergeBranch,
      );
    const linkedApprovers =
      linkedMR?.reviewers.filter((r) => r.decision === 'approved') ?? [];

    return (
      <aside
        className={`inspector ${className}`.trim()}
        style={{ padding: 14, gap: 12, overflowY: 'auto', ...style }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span className="section-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Icon name="git-commit" size={12} /> Commit Details
          </span>
          <span className="badge badge-info">{hash.slice(0, 8)}</span>
        </div>

        <div className="inspector-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>{selectedCommit.commit.message}</h3>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            <strong style={{ color: 'var(--text-primary)' }}>{selectedCommit.commit.authorName}</strong>{' '}
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              &lt;{selectedCommit.commit.authorEmail}&gt;
            </span>
          </div>
          {selectedCommit.commit.timestamp > 0 && (
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {new Date(selectedCommit.commit.timestamp * 1000).toLocaleString()}
            </div>
          )}
        </div>

        {linkedMR && (
          <div className="inspector-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="section-label">
                MR !{linkedMR.iid} ({linkedMR.state})
              </span>
              {onSelectMR && (
                <button
                  className="btn"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                  onClick={() => onSelectMR(linkedMR)}
                >
                  Open MR
                </button>
              )}
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{linkedMR.title}</div>
            <div>
              <div className="section-label" style={{ marginBottom: 6 }}>
                Approved By ({linkedApprovers.length})
              </div>
              {linkedApprovers.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No approvals recorded.</span>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {linkedApprovers.map((a) => (
                    <div
                      key={a.user.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '4px 6px',
                        borderRadius: 5,
                        background: 'var(--bg-canvas)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        {a.user.avatarUrl && (
                          <img
                            src={a.user.avatarUrl}
                            alt={a.user.name}
                            style={{ width: 20, height: 20, borderRadius: 99, objectFit: 'cover', flexShrink: 0 }}
                          />
                        )}
                        <span style={{ fontSize: 12, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {a.user.name}
                        </span>
                        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          @{a.user.username}
                        </span>
                      </div>
                      <span className="badge badge-ready">
                        <Icon name="check" size={10} /> Approved
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div>
          <div className="section-label" style={{ marginBottom: 6 }}>Parents</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {selectedCommit.commit.parents.length === 0 ? (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Root commit</span>
            ) : (
              selectedCommit.commit.parents.map((p) => (
                <span key={p} className="badge badge-info">
                  {p.slice(0, 7)}
                </span>
              ))
            )}
          </div>
        </div>
      </aside>
    );
  }

  // Working Tree Mode
  const staged = repo?.statusFiles.filter((f) => f.staged) ?? [];
  const unstaged = repo?.statusFiles.filter((f) => f.unstaged) ?? [];

  return (
    <aside className={`inspector ${className}`.trim()} style={{ padding: 12, gap: 10, ...style }}>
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
          <div className="diff-viewer">
            {diffText.split('\n').map((line, idx) => {
              const cls =
                line.startsWith('+') && !line.startsWith('+++')
                  ? 'diff-line diff-line-add'
                  : line.startsWith('-') && !line.startsWith('---')
                    ? 'diff-line diff-line-del'
                    : line.startsWith('@@')
                      ? 'diff-line diff-line-hunk'
                      : 'diff-line';
              return (
                <div key={idx} className={cls}>
                  {line || ' '}
                </div>
              );
            })}
          </div>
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
