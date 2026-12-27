import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Bell,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  RefreshCw,
  Settings,
  Upload,
  Download,
} from 'lucide-react';
import type { AccountConfig, GraphRow, MergeRequest, NotificationEvent } from '@gitpulse/core';
import type { RepoSnapshot } from '../main/git.js';
import type { AppConfig } from '../main/store.js';
import { CommitGraph } from './components/CommitGraph.js';
import { Sidebar } from './components/Sidebar.js';
import { RightInspector } from './components/RightInspector.js';
import { CreateMRModal, NotificationsModal, SettingsModal } from './components/Modals.js';

export const App: React.FC = () => {
  const [config, setConfig] = useState<AppConfig>({
    repos: [],
    pollIntervalSec: 60,
    destroyOnClose: true,
  });
  const [accounts, setAccounts] = useState<AccountConfig[]>([]);
  const [repo, setRepo] = useState<RepoSnapshot | null>(null);
  const [mergeRequests, setMergeRequests] = useState<MergeRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationEvent[]>([]);

  const [inspectorMode, setInspectorMode] = useState<'working' | 'commit' | 'mr'>('working');
  const [selectedCommit, setSelectedCommit] = useState<GraphRow | null>(null);
  const [selectedMR, setSelectedMR] = useState<MergeRequest | null>(null);

  const [showCreateMR, setShowCreateMR] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');

  const loadRepo = useCallback(async (repoPath: string) => {
    try {
      const snap = await window.gitpulse.getRepoSnapshot(repoPath);
      setRepo(snap);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const [cfg, accs, cached] = await Promise.all([
        window.gitpulse.getConfig(),
        window.gitpulse.listAccounts(),
        window.gitpulse.listCachedMRs(),
      ]);
      setConfig(cfg);
      setAccounts(accs);
      setMergeRequests(cached.mergeRequests);
      setNotifications(cached.notifications);
      const target = cfg.activeRepo ?? cfg.repos[0];
      if (target) await loadRepo(target);
    })();

    return window.gitpulse.onMRsUpdated((data) => {
      setMergeRequests(data.mergeRequests);
      setNotifications(data.notifications);
    });
  }, [loadRepo]);

  const handleOpenRepo = async () => {
    const picked = await window.gitpulse.pickRepo();
    if (!picked) return;
    const repos = config.repos.includes(picked) ? config.repos : [picked, ...config.repos];
    const nextCfg = await window.gitpulse.setConfig({ ...config, repos, activeRepo: picked });
    setConfig(nextCfg);
    await loadRepo(picked);
  };

  const handleNewBranch = async () => {
    if (!repo) return;
    const name = window.prompt('New branch name (e.g. features/my-task):');
    if (!name?.trim()) return;
    await window.gitpulse.createBranch(repo.path, name.trim());
    await loadRepo(repo.path);
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="app-shell">
      {/* Top GitKraken-style Toolbar */}
      <header className="toolbar">
        <div className="toolbar-group">
          <strong style={{ color: 'var(--accent)', marginRight: 6, fontSize: 14 }}>⚡ gitpulse</strong>
          <select
            className="select"
            style={{ width: 190 }}
            value={repo?.path ?? ''}
            onChange={(e) => {
              const p = e.target.value;
              if (!p) return;
              void window.gitpulse.setConfig({ ...config, activeRepo: p }).then(setConfig);
              void loadRepo(p);
            }}
          >
            {!repo && <option value="">Select repository...</option>}
            {config.repos.map((r) => (
              <option key={r} value={r}>
                {r.split('/').pop()}
              </option>
            ))}
          </select>
          <button className="btn" onClick={() => void handleOpenRepo()} title="Open Local Repo">
            <FolderOpen size={13} /> Open
          </button>
        </div>

        <div className="toolbar-group">
          <button
            className="btn"
            disabled={!repo}
            onClick={() => repo && void window.gitpulse.pull(repo.path).then(() => loadRepo(repo.path))}
          >
            <Download size={13} /> Pull
          </button>
          <button
            className="btn"
            disabled={!repo}
            onClick={() =>
              repo &&
              void window.gitpulse.push(repo.path, repo.currentBranch).then(() => loadRepo(repo.path))
            }
          >
            <Upload size={13} /> Push
          </button>
          <button className="btn" disabled={!repo} onClick={() => void handleNewBranch()}>
            <GitBranch size={13} /> Branch
          </button>
          <button
            className="btn"
            disabled={!repo}
            onClick={() => repo && void window.gitpulse.stashSave(repo.path).then(() => loadRepo(repo.path))}
          >
            <Archive size={13} /> Stash
          </button>
          <button
            className="btn btn-primary"
            disabled={accounts.length === 0}
            onClick={() => setShowCreateMR(true)}
          >
            <GitPullRequest size={13} /> Create MR
          </button>
        </div>

        <div className="toolbar-group">
          <button
            className="btn"
            onClick={() => {
              if (repo) void loadRepo(repo.path);
              void window.gitpulse.pollMRsNow();
            }}
            title="Refresh Repo & Poll MRs"
          >
            <RefreshCw size={13} />
          </button>
          <button className="btn" onClick={() => setShowNotifications(true)}>
            <Bell size={13} />
            {unreadCount > 0 && <span className="badge badge-ready">{unreadCount}</span>}
          </button>
          <button className="btn" onClick={() => setShowSettings(true)}>
            <Settings size={13} />
          </button>
        </div>
      </header>

      {statusBanner && (
        <div style={{ padding: '4px 12px', background: '#7f1d1d', fontSize: 12 }}>
          {statusBanner}
        </div>
      )}

      {/* 3-Pane Workspace */}
      <main className="workspace">
        <Sidebar
          repo={repo}
          mergeRequests={mergeRequests}
          selectedMRKey={inspectorMode === 'mr' ? selectedMR?.key ?? null : null}
          onCheckout={(branch) =>
            repo && void window.gitpulse.checkoutBranch(repo.path, branch).then(() => loadRepo(repo.path))
          }
          onSelectMR={(mr) => {
            setSelectedMR(mr);
            setInspectorMode('mr');
          }}
          onShowWorkingTree={() => setInspectorMode('working')}
        />

        <section className="graph-pane">
          <CommitGraph
            rows={repo?.graphRows ?? []}
            selectedHash={inspectorMode === 'commit' ? selectedCommit?.commit.hash ?? null : null}
            onSelectCommit={(row) => {
              setSelectedCommit(row);
              setInspectorMode('commit');
            }}
            mergeRequests={mergeRequests}
            onSelectMR={(mr) => {
              setSelectedMR(mr);
              setInspectorMode('mr');
            }}
          />
        </section>

        <RightInspector
          mode={inspectorMode}
          repo={repo}
          selectedCommit={selectedCommit}
          selectedMR={selectedMR}
          onRefreshRepo={() => repo && void loadRepo(repo.path)}
          onMRUpdated={(updated) => {
            setSelectedMR(updated);
            setMergeRequests((prev) => prev.map((m) => (m.key === updated.key ? updated : m)));
          }}
        />
      </main>

      {showCreateMR && (
        <CreateMRModal
          repo={repo}
          accounts={accounts}
          onClose={() => setShowCreateMR(false)}
          onCreated={(mr) => {
            setMergeRequests((prev) => [mr, ...prev]);
            setSelectedMR(mr);
            setInspectorMode('mr');
          }}
        />
      )}

      {showSettings && (
        <SettingsModal
          accounts={accounts}
          config={config}
          onSave={async (nextAccounts, nextConfig) => {
            const savedAccs = await window.gitpulse.saveAccounts(nextAccounts);
            const savedCfg = await window.gitpulse.setConfig(nextConfig);
            setAccounts(savedAccs);
            setConfig(savedCfg);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showNotifications && (
        <NotificationsModal
          notifications={notifications}
          onMarkAllRead={() =>
            void window.gitpulse.markAllNotificationsRead().then(setNotifications)
          }
          onSelectMRKey={(mrKey) => {
            const found = mergeRequests.find((m) => m.key === mrKey);
            if (found) {
              setSelectedMR(found);
              setInspectorMode('mr');
            }
          }}
          onClose={() => setShowNotifications(false)}
        />
      )}

      {/* gitmoire-style bottom status bar */}
      <footer
        className="mono"
        style={{
          height: 24,
          background: 'var(--bg-panel)',
          borderTop: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 12px',
          fontSize: 11,
          color: 'var(--text-muted)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ color: 'var(--accent)' }}>⎇ {repo?.currentBranch ?? 'no-branch'}</span>
          <span>{repo?.path ?? 'No repository open'}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>{repo ? `${repo.statusFiles.length} changes` : ''}</span>
          <span style={{ color: 'var(--green)' }}>
            {mergeRequests.filter((m) => m.readyToMerge).length} ready to merge
          </span>
        </div>
      </footer>
    </div>
  );
};
