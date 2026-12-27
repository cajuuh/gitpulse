import React, { useState } from 'react';
import { Icon } from './Icon.js';
import type { MergeRequest } from '@gitpulse/core';
import type { RepoSnapshot } from '../../main/git.js';

interface SidebarProps {
  repo: RepoSnapshot | null;
  mergeRequests: MergeRequest[];
  selectedMRKey: string | null;
  onCheckout: (branch: string) => void;
  onSelectMR: (mr: MergeRequest) => void;
  onShowWorkingTree: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export const Sidebar: React.FC<SidebarProps> = ({
  repo,
  mergeRequests,
  selectedMRKey,
  onCheckout,
  onSelectMR,
  onShowWorkingTree,
  className = '',
  style,
}) => {
  const [openSections, setOpenSections] = useState({
    local: true,
    remote: false,
    mrs: true,
    stashes: true,
    tags: false,
  });

  const toggle = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <aside className={`sidebar ${className}`.trim()} style={style}>
      {repo && (
        <div
          className="sidebar-item"
          style={{
            paddingLeft: 12,
            justifyContent: 'space-between',
            fontWeight: 600,
            color: 'var(--accent)',
            marginBottom: 6,
          }}
          onClick={onShowWorkingTree}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <span style={{ fontSize: 9 }}>●</span>
            <span>Working Changes</span>
          </span>
          {repo.statusFiles.length > 0 && (
            <span className="badge badge-info">{repo.statusFiles.length}</span>
          )}
        </div>
      )}

      {/* Merge / Pull Requests */}
      <div className="sidebar-section">
        <div className="sidebar-header" onClick={() => toggle('mrs')}>
          <span>Merge Requests ({mergeRequests.filter((m) => m.state === 'opened').length})</span>
          {openSections.mrs ? <Icon name="chevron-down" size={13} /> : <Icon name="chevron-right" size={13} />}
        </div>
        {openSections.mrs &&
          mergeRequests
            .filter((m) => m.state === 'opened')
            .map((mr) => {
            const statusClass = mr.readyToMerge
              ? 'badge-ready'
              : mr.pipelineStatus === 'failed'
                ? 'badge-failed'
                : 'badge-review';
            const statusLabel = mr.readyToMerge
              ? 'Ready'
              : mr.pipelineStatus === 'failed'
                ? 'Failed'
                : 'Review';
            return (
              <div
                key={mr.key}
                className={`sidebar-item ${selectedMRKey === mr.key ? 'active' : ''}`}
                style={{ justifyContent: 'space-between', gap: 6, paddingRight: 10 }}
                onClick={() => onSelectMR(mr)}
                title={`${mr.projectName} !${mr.iid}: ${mr.title}`}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  <Icon
                    name="git-pull-request"
                    size={13}
                    style={{
                      color: mr.readyToMerge
                        ? 'var(--green)'
                        : mr.pipelineStatus === 'failed'
                          ? 'var(--red)'
                          : 'var(--amber)',
                    }}
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    #{mr.iid} {mr.title}
                  </span>
                </span>
                <span className={`badge ${statusClass}`} style={{ flexShrink: 0, fontSize: 10, padding: '0 5px' }}>
                  {statusLabel}
                </span>
              </div>
            );
          })}
      </div>

      {/* Local Branches */}
      {repo && (
        <div className="sidebar-section">
          <div className="sidebar-header" onClick={() => toggle('local')}>
            <span>Local ({repo.localBranches.length})</span>
            {openSections.local ? <Icon name="chevron-down" size={13} /> : <Icon name="chevron-right" size={13} />}
          </div>
          {openSections.local &&
            repo.localBranches.map((b) => (
              <div
                key={b}
                className={`sidebar-item ${repo.currentBranch === b ? 'active' : ''}`}
                onDoubleClick={() => onCheckout(b)}
                title="Double-click to checkout"
              >
                <Icon name="git-branch" size={13} />
                <span>{b}</span>
              </div>
            ))}
        </div>
      )}

      {/* Remote Branches */}
      {repo && (
        <div className="sidebar-section">
          <div className="sidebar-header" onClick={() => toggle('remote')}>
            <span>Remote ({repo.remoteBranches.length})</span>
            {openSections.remote ? <Icon name="chevron-down" size={13} /> : <Icon name="chevron-right" size={13} />}
          </div>
          {openSections.remote &&
            repo.remoteBranches.map((b) => (
              <div key={b} className="sidebar-item">
                <Icon name="cloud" size={13} />
                <span>{b}</span>
              </div>
            ))}
        </div>
      )}

      {/* Stashes */}
      {repo && repo.stashes.length > 0 && (
        <div className="sidebar-section">
          <div className="sidebar-header" onClick={() => toggle('stashes')}>
            <span>Stashes ({repo.stashes.length})</span>
            {openSections.stashes ? <Icon name="chevron-down" size={13} /> : <Icon name="chevron-right" size={13} />}
          </div>
          {openSections.stashes &&
            repo.stashes.map((s) => (
              <div key={s.index} className="sidebar-item">
                <Icon name="archive" size={13} />
                <span>{s.message || s.index}</span>
              </div>
            ))}
        </div>
      )}

      {/* Tags */}
      {repo && repo.tags.length > 0 && (
        <div className="sidebar-section">
          <div className="sidebar-header" onClick={() => toggle('tags')}>
            <span>Tags ({repo.tags.length})</span>
            {openSections.tags ? <Icon name="chevron-down" size={13} /> : <Icon name="chevron-right" size={13} />}
          </div>
          {openSections.tags &&
            repo.tags.map((t) => (
              <div key={t} className="sidebar-item">
                <Icon name="tag" size={13} />
                <span>{t}</span>
              </div>
            ))}
        </div>
      )}
    </aside>
  );
};
