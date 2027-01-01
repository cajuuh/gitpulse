import React, { useMemo, useState } from 'react';
import { Icon } from './Icon.js';
import type { GraphRow, MergeRequest } from '@gitpulse/core';

const LANE_COLORS = [
  'var(--graph-0)',
  'var(--graph-1)',
  'var(--graph-2)',
  'var(--graph-3)',
  'var(--graph-4)',
  'var(--graph-5)',
];
const ROW_HEIGHT = 34;
const LANE_WIDTH = 24;
const PAD_LEFT = 18;
const AVATAR_RADIUS = 9.5;
const APPROVER_RADIUS = 8;
const APPROVER_STEP = 20;

interface CommitGraphProps {
  rows: GraphRow[];
  selectedHash: string | null;
  onSelectCommit: (row: GraphRow) => void;
  mergeRequests: MergeRequest[];
  onSelectMR: (mr: MergeRequest) => void;
}

function formatTime(ts: number): string {
  if (!ts) return '';
  const diff = Math.floor(Date.now() / 1000) - ts;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86400)}d`;
}

function getInitials(name: string): string {
  const withoutDomain = name.includes('@') ? name.split('@')[0] : name;
  const parts = withoutDomain
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const CommitGraph: React.FC<CommitGraphProps> = ({
  rows,
  selectedHash,
  onSelectCommit,
  mergeRequests,
  onSelectMR,
}) => {
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isFiltered = trimmedQuery.length > 0;

  const visibleRows = useMemo(() => {
    if (!trimmedQuery) return rows;
    return rows.filter((r) => {
      const msg = r.commit.message.toLowerCase();
      const author = r.commit.authorName.toLowerCase();
      const hash = r.commit.hash.toLowerCase();
      const refs = r.commit.refs.join(' ').toLowerCase();
      return (
        msg.includes(trimmedQuery) ||
        author.includes(trimmedQuery) ||
        hash.includes(trimmedQuery) ||
        refs.includes(trimmedQuery)
      );
    });
  }, [rows, trimmedQuery]);

  const mrByBranch = useMemo(() => {
    const map = new Map<string, MergeRequest>();
    for (const mr of mergeRequests) {
      const existing = map.get(mr.sourceBranch);
      if (!existing || (existing.state !== 'opened' && mr.state === 'opened')) {
        map.set(mr.sourceBranch, mr);
      }
    }
    return map;
  }, [mergeRequests]);

  const approversByHash = useMemo(() => {
    const map = new Map<string, { mr: MergeRequest; approvers: MergeRequest['reviewers'] }>();
    const mrBySha = new Map<string, MergeRequest>();
    const mrByMergeSha = new Map<string, MergeRequest>();
    const rowHashes = new Set(rows.map((r) => r.commit.hash));
    for (const mr of mergeRequests) {
      if (mr.headSha) mrBySha.set(mr.headSha, mr);
      if (mr.mergeCommitSha) mrByMergeSha.set(mr.mergeCommitSha, mr);
    }

    const attach = (hash: string, mr: MergeRequest | undefined) => {
      if (!mr || map.has(hash)) return;
      const approvers = mr.reviewers.filter((rev) => rev.decision === 'approved');
      if (approvers.length > 0) {
        map.set(hash, { mr, approvers });
      }
    };

    for (const r of rows) {
      // 1. Exact head SHA match (open/merged) or squash/fast-forward merge commit match
      attach(r.commit.hash, mrBySha.get(r.commit.hash));
      if (r.commit.parents.length < 2) {
        attach(r.commit.hash, mrByMergeSha.get(r.commit.hash));
      }

      // 2. Branch ref match (open MRs)
      for (const ref of r.commit.refs) {
        const cleanRef = ref.replace(/^HEAD -> /, '').replace(/^origin\//, '');
        attach(r.commit.hash, mrByBranch.get(cleanRef));
      }

      // 3. Merge commit match: attach approvers to merged branch tip (parents[1]) when visible, else merge commit
      if (r.commit.parents.length >= 2) {
        const mergeBranchMatch =
          r.commit.message.match(/^Merge branch '([^']+)'/) ??
          r.commit.message.match(/^Merge pull request #\d+ from [^/]+\/(\S+)/);
        const branchName = mergeBranchMatch?.[1];
        const mr =
          mrByMergeSha.get(r.commit.hash) ??
          (branchName ? mrByBranch.get(branchName) : undefined);
        if (mr) {
          const targetHash = rowHashes.has(r.commit.parents[1])
            ? r.commit.parents[1]
            : r.commit.hash;
          attach(targetHash, mr);
        }
      }
    }
    return map;
  }, [rows, mergeRequests, mrByBranch]);

  const maxLanes = useMemo(
    () => Math.max(1, ...rows.map((r) => Math.max(r.lane, ...r.edges.map((e) => e.toLane)) + 1)),
    [rows],
  );
  const maxVisibleApprovers = useMemo(
    () =>
      Math.min(
        4,
        Math.max(
          0,
          ...visibleRows.map((r) => approversByHash.get(r.commit.hash)?.approvers.length ?? 0),
        ),
      ),
    [visibleRows, approversByHash],
  );
  const baseGraphWidth = isFiltered ? PAD_LEFT + LANE_WIDTH + 10 : PAD_LEFT + maxLanes * LANE_WIDTH + 12;
  const approverStartX = baseGraphWidth + 4;
  const svgWidth =
    maxVisibleApprovers > 0
      ? approverStartX + maxVisibleApprovers * APPROVER_STEP + 6
      : baseGraphWidth;
  const svgHeight = visibleRows.length * ROW_HEIGHT;

  // Normalize author display names by email so commits from the same person share identical initials
  const canonicalNameByEmail = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) {
      const email = r.commit.authorEmail.trim().toLowerCase();
      if (!email) continue;
      const existing = map.get(email);
      if (!existing || r.commit.authorName.trim().length > existing.length) {
        map.set(email, r.commit.authorName.trim());
      }
    }
    return map;
  }, [rows]);

  if (!rows.length) {
    return (
      <div style={{ padding: 32, color: 'var(--text-secondary)', textAlign: 'center' }}>
        Open a local Git repository from the top bar to visualize its commit graph.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Search & History Filter Bar */}
      <div className="graph-filter-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              padding: '3px 9px',
              borderRadius: 5,
              fontSize: 11.5,
              fontWeight: 600,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            History
          </span>
          <span className="graph-count-label" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {isFiltered ? `${visibleRows.length} of ${rows.length} commits` : `${rows.length} commits`}
          </span>
        </div>

        <div className="graph-search-wrap" style={{ position: 'relative', width: 240 }}>
          <Icon
            name="search"
            size={12}
            style={{
              position: 'absolute',
              left: 8,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            className="input"
            style={{
              height: 25,
              paddingLeft: 26,
              paddingRight: searchQuery ? 24 : 8,
              fontSize: 11.5,
            }}
            placeholder="Search commits, messages, SHAs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <span
              onClick={() => setSearchQuery('')}
              style={{
                position: 'absolute',
                right: 7,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                display: 'inline-flex',
              }}
            >
              <Icon name="x" size={12} />
            </span>
          )}
        </div>
      </div>

      {/* gitmoire-style table column header */}
      <div
        style={{
          height: 28,
          display: 'flex',
          alignItems: 'center',
          paddingLeft: svgWidth + 6,
          paddingRight: 12,
          gap: 8,
          background: 'var(--bg-panel)',
          borderBottom: '1px solid var(--border-subtle)',
          fontSize: 10.5,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.07em',
          color: 'var(--text-muted)',
          position: 'sticky',
          top: 0,
          zIndex: 5,
        }}
      >
        <span style={{ flex: 1 }}>Commit / Refs</span>
        <span className="mono graph-col-sha" style={{ width: 58 }}>SHA</span>
        <span className="graph-col-author" style={{ width: 140 }}>Author</span>
        <span style={{ width: 38, textAlign: 'right' }}>Age</span>
      </div>

      <div style={{ position: 'relative', minHeight: svgHeight, flex: 1 }}>
      <svg
        width={svgWidth}
        height={svgHeight}
        style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', zIndex: 1 }}
      >
        <defs>
          {visibleRows.map((row, idx) => {
            const lane = isFiltered ? 0 : row.lane;
            const rowIndex = isFiltered ? idx : row.row;
            const cx = PAD_LEFT + lane * LANE_WIDTH;
            const cy = rowIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
            const entry = approversByHash.get(row.commit.hash);
            const approvers = entry?.approvers.slice(0, 4) ?? [];
            return (
              <React.Fragment key={`clip-${row.commit.hash}`}>
                <clipPath id={`avatar-clip-${row.commit.hash}`}>
                  <circle cx={cx} cy={cy} r={AVATAR_RADIUS - 1} />
                </clipPath>
                {approvers.map((rev, aIdx) => (
                  <clipPath
                    key={`app-clip-${row.commit.hash}-${rev.user.id}`}
                    id={`approver-clip-${row.commit.hash}-${rev.user.id}`}
                  >
                    <circle
                      cx={approverStartX + aIdx * APPROVER_STEP}
                      cy={cy}
                      r={APPROVER_RADIUS - 1}
                    />
                  </clipPath>
                ))}
              </React.Fragment>
            );
          })}
        </defs>

        {!isFiltered &&
          rows.map((row) =>
            row.edges.map((edge, idx) => {
              const x1 = PAD_LEFT + edge.fromLane * LANE_WIDTH;
              const y1 = edge.fromRow * ROW_HEIGHT + ROW_HEIGHT / 2;
              const x2 = PAD_LEFT + edge.toLane * LANE_WIDTH;
              const y2 = edge.toRow * ROW_HEIGHT + ROW_HEIGHT / 2;
              const color = LANE_COLORS[edge.colorIndex % LANE_COLORS.length];

              if (x1 === x2) {
                return (
                  <line
                    key={`${row.commit.hash}-${idx}`}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={color}
                    strokeWidth={2}
                  />
                );
              }
              const midY = y1 + (y2 - y1) * 0.5;
              return (
                <path
                  key={`${row.commit.hash}-${idx}`}
                  d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                  fill="none"
                  stroke={color}
                  strokeWidth={2}
                />
              );
            }),
          )}

        {visibleRows.map((row, idx) => {
          const lane = isFiltered ? 0 : row.lane;
          const rowIndex = isFiltered ? idx : row.row;
          const cx = PAD_LEFT + lane * LANE_WIDTH;
          const cy = rowIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
          const color = LANE_COLORS[row.colorIndex % LANE_COLORS.length];
          const avatarUrl = row.commit.authorAvatarUrl;
          const showImage = Boolean(avatarUrl && !failedAvatars[row.commit.hash]);
          const approverEntry = approversByHash.get(row.commit.hash);
          const visibleApprovers = approverEntry?.approvers.slice(0, 4) ?? [];

          return (
            <g key={row.commit.hash}>
              {visibleApprovers.length > 0 && (
                <line
                  x1={cx + AVATAR_RADIUS}
                  y1={cy}
                  x2={approverStartX + (visibleApprovers.length - 1) * APPROVER_STEP}
                  y2={cy}
                  stroke="var(--green)"
                  strokeWidth={1.75}
                  strokeDasharray="2.5 2.5"
                  strokeOpacity={0.85}
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={AVATAR_RADIUS}
                fill="var(--bg-panel)"
                stroke={color}
                strokeWidth={2}
              />
              <text
                x={cx}
                y={cy + 3}
                textAnchor="middle"
                fontSize={8.5}
                fontWeight={700}
                fill={color}
                fontFamily="Inter, sans-serif"
              >
                {getInitials(
                  canonicalNameByEmail.get(row.commit.authorEmail.trim().toLowerCase()) ??
                    row.commit.authorName,
                )}
              </text>
              {showImage && (
                <image
                  href={avatarUrl}
                  x={cx - (AVATAR_RADIUS - 1)}
                  y={cy - (AVATAR_RADIUS - 1)}
                  width={(AVATAR_RADIUS - 1) * 2}
                  height={(AVATAR_RADIUS - 1) * 2}
                  clipPath={`url(#avatar-clip-${row.commit.hash})`}
                  preserveAspectRatio="xMidYMid slice"
                  onError={() =>
                    setFailedAvatars((prev) => ({ ...prev, [row.commit.hash]: true }))
                  }
                />
              )}
              {approverEntry &&
                visibleApprovers.map((rev, aIdx) => {
                  const ax = approverStartX + aIdx * APPROVER_STEP;
                  const failKey = `app-${row.commit.hash}-${rev.user.id}`;
                  const showAppImg = Boolean(rev.user.avatarUrl && !failedAvatars[failKey]);
                  return (
                    <g
                      key={rev.user.id}
                      style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectMR(approverEntry.mr);
                      }}
                    >
                      <title>{`${rev.user.name} (@${rev.user.username}) — Approved !${approverEntry.mr.iid}`}</title>
                      <circle
                        cx={ax}
                        cy={cy}
                        r={APPROVER_RADIUS}
                        fill="var(--bg-panel)"
                        stroke="var(--green)"
                        strokeWidth={1.75}
                      />
                      <text
                        x={ax}
                        y={cy + 2.8}
                        textAnchor="middle"
                        fontSize={7.5}
                        fontWeight={700}
                        fill="var(--green)"
                        fontFamily="Inter, sans-serif"
                      >
                        {getInitials(rev.user.name || rev.user.username)}
                      </text>
                      {showAppImg && (
                        <image
                          href={rev.user.avatarUrl}
                          x={ax - (APPROVER_RADIUS - 1)}
                          y={cy - (APPROVER_RADIUS - 1)}
                          width={(APPROVER_RADIUS - 1) * 2}
                          height={(APPROVER_RADIUS - 1) * 2}
                          clipPath={`url(#approver-clip-${row.commit.hash}-${rev.user.id})`}
                          preserveAspectRatio="xMidYMid slice"
                          onError={() =>
                            setFailedAvatars((prev) => ({ ...prev, [failKey]: true }))
                          }
                        />
                      )}
                    </g>
                  );
                })}
            </g>
          );
        })}
      </svg>

      {visibleRows.map((row) => {
        const isSelected = selectedHash === row.commit.hash;
        const color = LANE_COLORS[row.colorIndex % LANE_COLORS.length];

        return (
          <div
            key={row.commit.hash}
            onClick={() => onSelectCommit(row)}
            style={{
              height: ROW_HEIGHT,
              paddingLeft: svgWidth + 6,
              paddingRight: 12,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              background: isSelected ? 'hsl(var(--primary) / 0.1)' : 'transparent',
              borderLeft: isSelected ? '2px solid var(--accent)' : '2px solid transparent',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            {(() => {
              const seenMrKeys = new Set<string>();
              return row.commit.refs.slice(0, 3).map((ref) => {
                const cleanRef = ref.replace(/^HEAD -> /, '').replace(/^origin\//, '');
                const mr = mrByBranch.get(cleanRef);
                const mrKey = mr ? `${mr.provider}:${mr.iid}` : null;
                const showMr = Boolean(mr && mrKey && !seenMrKeys.has(mrKey));
                if (showMr && mrKey) seenMrKeys.add(mrKey);
                return (
                  <React.Fragment key={ref}>
                    <span
                      className="mono"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '1px 6px',
                        borderRadius: 4,
                        fontSize: 10.5,
                        fontWeight: 600,
                        background: `color-mix(in srgb, ${color} 14%, transparent)`,
                        color,
                        border: `1px solid color-mix(in srgb, ${color} 38%, transparent)`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <Icon name="git-branch" size={10} />
                      {ref}
                    </span>
                    {showMr && mr && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMR(mr);
                        }}
                        className={`badge ${mr.readyToMerge ? 'badge-ready' : mr.pipelineStatus === 'failed' ? 'badge-failed' : 'badge-review'}`}
                        title={`Open MR !${mr.iid}`}
                        style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                      >
                        !{mr.iid} {mr.readyToMerge ? 'Ready' : 'Review'}
                      </span>
                    )}
                  </React.Fragment>
                );
              });
            })()}

            <span
              style={{
                flex: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: 'var(--text-primary)',
                fontSize: 12.5,
              }}
            >
              {row.commit.message}
            </span>
            <span
              className="mono graph-col-sha"
              style={{ color: 'var(--text-muted)', fontSize: 11, width: 58, whiteSpace: 'nowrap' }}
            >
              {row.commit.hash.slice(0, 7)}
            </span>
            <span
              className="graph-col-author"
              style={{
                color: 'var(--text-secondary)',
                fontSize: 11.5,
                width: 140,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {row.commit.authorName}
            </span>
            <span
              className="mono"
              style={{ color: 'var(--text-muted)', fontSize: 11, width: 38, textAlign: 'right' }}
            >
              {formatTime(row.commit.timestamp)}
            </span>
          </div>
        );
      })}
      </div>
    </div>
  );
};
