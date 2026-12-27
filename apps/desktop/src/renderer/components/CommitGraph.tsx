import React, { useMemo, useState } from 'react';
import type { GraphRow, MergeRequest } from '@gitpulse/core';

const LANE_COLORS = ['#6cc5f5', '#b2ee9d', '#d2a3f8', '#da6797', '#c7c46b', '#7dd3fc'];
const ROW_HEIGHT = 34;
const LANE_WIDTH = 24;
const PAD_LEFT = 18;
const AVATAR_RADIUS = 9.5;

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

  const maxLanes = useMemo(
    () => Math.max(1, ...rows.map((r) => Math.max(r.lane, ...r.edges.map((e) => e.toLane)) + 1)),
    [rows],
  );
  const svgWidth = PAD_LEFT + maxLanes * LANE_WIDTH + 12;
  const svgHeight = rows.length * ROW_HEIGHT;

  const mrByBranch = useMemo(() => {
    const map = new Map<string, MergeRequest>();
    for (const mr of mergeRequests) {
      map.set(mr.sourceBranch, mr);
    }
    return map;
  }, [mergeRequests]);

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
        <span className="mono" style={{ width: 58 }}>SHA</span>
        <span style={{ width: 140 }}>Author</span>
        <span style={{ width: 38, textAlign: 'right' }}>Age</span>
      </div>

      <div style={{ position: 'relative', minHeight: svgHeight, flex: 1 }}>
      <svg
        width={svgWidth}
        height={svgHeight}
        style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
      >
        <defs>
          {rows.map((row) => {
            const cx = PAD_LEFT + row.lane * LANE_WIDTH;
            const cy = row.row * ROW_HEIGHT + ROW_HEIGHT / 2;
            return (
              <clipPath key={`clip-${row.commit.hash}`} id={`avatar-clip-${row.commit.hash}`}>
                <circle cx={cx} cy={cy} r={AVATAR_RADIUS - 1} />
              </clipPath>
            );
          })}
        </defs>

        {rows.map((row) =>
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

        {rows.map((row) => {
          const cx = PAD_LEFT + row.lane * LANE_WIDTH;
          const cy = row.row * ROW_HEIGHT + ROW_HEIGHT / 2;
          const color = LANE_COLORS[row.colorIndex % LANE_COLORS.length];
          const avatarUrl = row.commit.authorAvatarUrl;
          const showImage = Boolean(avatarUrl && !failedAvatars[row.commit.hash]);

          return (
            <g key={row.commit.hash}>
              <circle
                cx={cx}
                cy={cy}
                r={AVATAR_RADIUS}
                fill="#13131e"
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
            </g>
          );
        })}
      </svg>

      {rows.map((row) => {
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
              background: isSelected ? 'hsla(200, 87.3%, 69%, 0.09)' : 'transparent',
              borderLeft: isSelected ? '2px solid var(--accent)' : '2px solid transparent',
              borderBottom: '1px solid rgba(255,255,255,0.025)',
            }}
          >
            {row.commit.refs.slice(0, 3).map((ref) => {
              const cleanRef = ref.replace(/^HEAD -> /, '').replace(/^origin\//, '');
              const mr = mrByBranch.get(cleanRef);
              return (
                <React.Fragment key={ref}>
                  <span
                    style={{
                      padding: '1px 6px',
                      borderRadius: 4,
                      fontSize: 11,
                      fontWeight: 600,
                      background: `${color}22`,
                      color,
                      border: `1px solid ${color}55`,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {ref}
                  </span>
                  {mr && (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectMR(mr);
                      }}
                      className={`badge ${mr.readyToMerge ? 'badge-ready' : mr.pipelineStatus === 'failed' ? 'badge-failed' : 'badge-review'}`}
                      title={`Open MR !${mr.iid}`}
                    >
                      !{mr.iid} {mr.readyToMerge ? 'Ready' : 'Review'}
                    </span>
                  )}
                </React.Fragment>
              );
            })}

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
              className="mono"
              style={{ color: 'var(--text-muted)', fontSize: 11, width: 58, whiteSpace: 'nowrap' }}
            >
              {row.commit.hash.slice(0, 7)}
            </span>
            <span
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
