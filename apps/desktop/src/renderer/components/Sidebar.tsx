import React, { useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Cloud,
  GitBranch,
  GitPullRequest,
  Tag,
} from 'lucide-react';
import type { MergeRequest } from '@gitpulse/core';
import type { RepoSnapshot } from '../../main/git.js';

interface SidebarProps {
  repo: RepoSnapshot | null;
  mergeRequests: MergeRequest[];
  selectedMRKey: string | null;
  onCheckout: (branch: string) => void;
  onSelectMR: (mr: MergeRequest) => void;
  onShowWorkingTree: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  repo,
  mergeRequests,
  selectedMRKey,
  onCheckout,
  onSelectMR,
  onShowWorkingTree,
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
    <aside className="sidebar">
      {repo && (
        <div
          className="sidebar-item"
          style={{ paddingLeft: 12, fontWeight: 600, color: 'var(--accent)' }}
          onClick={onShowWorkingTree}
        >
          <span>●</span>
          <span>Working Changes ({repo.statusFiles.length})</span>
        </div>
      )}

      {/* Merge / Pull Requests */}
      <div className="sidebar-section">
        <div className="sidebar-header" onClick={() => toggle('mrs')}>
          <span>Merge / Pull Requests ({mergeRequests.length})</span>
          {openSections.mrs ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </div>
        {openSections.mrs &&
          mergeRequests.map((mr) => {
            const dotColor = mr.readyToMerge
              ? 'var(--green)'
              : mr.pipelineStatus === 'failed'
                ? 'var(--red)'
                : 'var(--amber)';
            return (
              <div
                key={mr.key}
                className={`sidebar-item ${selectedMRKey === mr.key ? 'active' : ''}`}
                onClick={() => onSelectMR(mr)}
                title={`${mr.projectName} !${mr.iid}: ${mr.title}`}
              >
                <GitPullRequest size={13} style={{ color: dotColor, flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  !{mr.iid} {mr.title}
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
            {openSections.local ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </div>
          {openSections.local &&
            repo.localBranches.map((b) => (
              <div
                key={b}
                className={`sidebar-item ${repo.currentBranch === b ? 'active' : ''}`}
                onDoubleClick={() => onCheckout(b)}
                title="Double-click to checkout"
              >
                <GitBranch size={13} style={{ flexShrink: 0 }} />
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
            {openSections.remote ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </div>
          {openSections.remote &&
            repo.remoteBranches.map((b) => (
              <div key={b} className="sidebar-item">
                <Cloud size={13} style={{ flexShrink: 0 }} />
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
            {openSections.stashes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </div>
          {openSections.stashes &&
            repo.stashes.map((s) => (
              <div key={s.index} className="sidebar-item">
                <Archive size={13} style={{ flexShrink: 0 }} />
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
            {openSections.tags ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </div>
          {openSections.tags &&
            repo.tags.map((t) => (
              <div key={t} className="sidebar-item">
                <Tag size={13} style={{ flexShrink: 0 }} />
                <span>{t}</span>
              </div>
            ))}
        </div>
      )}
    </aside>
  );
};
