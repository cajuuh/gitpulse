import React, { useCallback, useEffect, useState } from 'react';
import {
  getTheme,
  parseRemoteUrl,
  type AccountConfig,
  type GraphRow,
  type MergeRequest,
  type NotificationEvent,
} from '@gitpulse/core';
import { GitPulseLogo, Icon, ProviderIcon } from './components/Icon.js';
import type { RepoSnapshot } from '../main/git.js';
import type { AppConfig } from '../main/store.js';
import { applyDesktopTheme, resolveDesktopTheme } from './theme.js';
import { CommitGraph } from './components/CommitGraph.js';
import { PipelinesView } from './components/PipelinesView.js';
import { Sidebar } from './components/Sidebar.js';
import { RightInspector } from './components/RightInspector.js';
import { AccountsModal, CreateMRModal, NotificationsModal, SettingsModal } from './components/Modals.js';

export const App: React.FC = () => {
  const [config, setConfig] = useState<AppConfig>({
    repos: [],
    pollIntervalSec: 60,
    destroyOnClose: true,
    themeMode: 'system',
    darkTheme: 'dark-magic',
    lightTheme: 'dark-magic-light',
    uiScale: 1.1,
  });
  const [accounts, setAccounts] = useState<AccountConfig[]>([]);
  const [repo, setRepo] = useState<RepoSnapshot | null>(null);
  const [mergeRequests, setMergeRequests] = useState<MergeRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationEvent[]>([]);

  const [activeTab, setActiveTab] = useState<'graph' | 'pipelines'>(() => {
    const saved = localStorage.getItem('gitpulse.activeTab');
    return saved === 'pipelines' ? 'pipelines' : 'graph';
  });
  const [pipelineBadge, setPipelineBadge] = useState<{ running: number; failed: number }>({
    running: 0,
    failed: 0,
  });

  const [inspectorMode, setInspectorMode] = useState<'working' | 'commit' | 'mr'>('working');
  const [selectedCommit, setSelectedCommit] = useState<GraphRow | null>(null);
  const [selectedMR, setSelectedMR] = useState<MergeRequest | null>(null);

  const [showCreateMR, setShowCreateMR] = useState(false);
  const [showAccounts, setShowAccounts] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Collapsible / resizable drawer layout state
  const [isDrawerMode, setIsDrawerMode] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 960 : false,
  );
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    const saved = localStorage.getItem('gitpulse.sidebarOpen');
    if (saved !== null) return saved === 'true';
    return typeof window !== 'undefined' ? window.innerWidth > 960 : true;
  });
  const [inspectorOpen, setInspectorOpen] = useState(() => {
    const saved = localStorage.getItem('gitpulse.inspectorOpen');
    if (saved !== null) return saved === 'true';
    return typeof window !== 'undefined' ? window.innerWidth > 960 : true;
  });
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const n = Number(localStorage.getItem('gitpulse.sidebarWidth'));
    return Number.isFinite(n) && n >= 160 && n <= 380 ? n : 236;
  });
  const [inspectorWidth, setInspectorWidth] = useState(() => {
    const n = Number(localStorage.getItem('gitpulse.inspectorWidth'));
    return Number.isFinite(n) && n >= 280 && n <= 560 ? n : 390;
  });
  const [resizingPane, setResizingPane] = useState<'left' | 'right' | null>(null);

  useEffect(() => {
    const onResize = () => {
      const narrow = window.innerWidth <= 960;
      setIsDrawerMode(narrow);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    localStorage.setItem('gitpulse.activeTab', activeTab);
  }, [activeTab]);

  useEffect(() => {
    localStorage.setItem('gitpulse.sidebarOpen', String(sidebarOpen));
  }, [sidebarOpen]);

  useEffect(() => {
    localStorage.setItem('gitpulse.inspectorOpen', String(inspectorOpen));
  }, [inspectorOpen]);

  useEffect(() => {
    if (!resizingPane) return;
    const onMouseMove = (e: MouseEvent) => {
      if (resizingPane === 'left') {
        const next = Math.min(380, Math.max(160, e.clientX));
        setSidebarWidth(next);
        localStorage.setItem('gitpulse.sidebarWidth', String(next));
      } else {
        const next = Math.min(560, Math.max(280, window.innerWidth - e.clientX));
        setInspectorWidth(next);
        localStorage.setItem('gitpulse.inspectorWidth', String(next));
      }
    };
    const onMouseUp = () => setResizingPane(null);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [resizingPane]);

  useEffect(() => {
    window.gitpulse.setZoomFactor(config.uiScale ?? 1.1);
  }, [config.uiScale]);

  useEffect(() => {
    const updateScale = (nextRaw: number) => {
      const clamped = Math.round(Math.min(1.75, Math.max(0.85, nextRaw)) * 100) / 100;
      setConfig((prev) => {
        const updated = { ...prev, uiScale: clamped };
        void window.gitpulse.setConfig(updated);
        return updated;
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (key === 'j') {
        e.preventDefault();
        setInspectorOpen((v) => !v);
      } else if (key === '1') {
        e.preventDefault();
        setActiveTab('graph');
      } else if (key === '2') {
        e.preventDefault();
        setActiveTab('pipelines');
      } else if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        updateScale((config.uiScale ?? 1.1) + 0.1);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        updateScale((config.uiScale ?? 1.1) - 0.1);
      } else if (e.key === '0') {
        e.preventDefault();
        updateScale(1.1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [config.uiScale]);

  const loadRepo = useCallback(async (repoPath: string) => {
    try {
      const snap = await window.gitpulse.getRepoSnapshot(repoPath);
      setRepo(snap);
    } catch (err) {
      setStatusBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  const handleRefreshAll = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        repo ? loadRepo(repo.path) : Promise.resolve(),
        window.gitpulse.pollMRsNow(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, repo, loadRepo]);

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
      setSelectedMR((prev) => {
        if (!prev) return prev;
        return data.mergeRequests.find((m) => m.key === prev.key) ?? prev;
      });
    });
  }, [loadRepo]);

  const activeThemeId = resolveDesktopTheme({
    mode: config.themeMode,
    darkTheme: config.darkTheme,
    lightTheme: config.lightTheme,
  });
  const activeTheme = getTheme(activeThemeId);

  useEffect(() => {
    applyDesktopTheme(activeThemeId);
  }, [activeThemeId]);

  useEffect(() => {
    const syncActivity = () => {
      document.body.classList.toggle('app-inactive', document.hidden || !document.hasFocus());
    };
    syncActivity();
    window.addEventListener('blur', syncActivity);
    window.addEventListener('focus', syncActivity);
    document.addEventListener('visibilitychange', syncActivity);
    return () => {
      window.removeEventListener('blur', syncActivity);
      window.removeEventListener('focus', syncActivity);
      document.removeEventListener('visibilitychange', syncActivity);
    };
  }, []);

  useEffect(() => {
    if (config.themeMode !== 'system' && config.themeMode !== undefined) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      applyDesktopTheme(
        resolveDesktopTheme({
          mode: config.themeMode,
          darkTheme: config.darkTheme,
          lightTheme: config.lightTheme,
        }),
      );
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [config.themeMode, config.darkTheme, config.lightTheme]);

  const handleToggleThemeBase = async () => {
    const nextMode = activeTheme.base === 'dark' ? 'light' : 'dark';
    const nextCfg = await window.gitpulse.setConfig({ ...config, themeMode: nextMode });
    setConfig(nextCfg);
  };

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
          <button
            className={`btn btn-icon ${sidebarOpen ? 'btn-primary' : ''}`}
            onClick={() => setSidebarOpen((v) => !v)}
            title="Toggle Left Sidebar (Ctrl/Cmd+B)"
          >
            <Icon name="layout-sidebar" size={14} />
          </button>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              marginRight: 4,
              fontWeight: 700,
              fontSize: 13.5,
              letterSpacing: '-0.01em',
              color: 'var(--text-primary)',
            }}
          >
            <GitPulseLogo size={20} />
            <span>gitpulse</span>
          </div>
          <select
            className="select"
            style={{ width: 170, height: 28, padding: '2px 8px', fontSize: 12 }}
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
          <button className="btn btn-icon" onClick={() => void handleOpenRepo()} title="Open Local Repo">
            <Icon name="folder-open" size={13} />
          </button>

          <span className="toolbar-divider" />

          <button
            className="btn"
            disabled={!repo}
            onClick={() => repo && void window.gitpulse.pull(repo.path).then(() => loadRepo(repo.path))}
          >
            <Icon name="download" size={13} /> Pull
          </button>
          <button
            className="btn"
            disabled={!repo}
            onClick={() =>
              repo &&
              void window.gitpulse.push(repo.path, repo.currentBranch).then(() => loadRepo(repo.path))
            }
          >
            <Icon name="upload" size={13} /> Push
          </button>
          <button className="btn" disabled={!repo} onClick={() => void handleNewBranch()}>
            <Icon name="git-branch" size={13} /> Branch
          </button>
          <button
            className="btn"
            disabled={!repo}
            onClick={() => repo && void window.gitpulse.stashSave(repo.path).then(() => loadRepo(repo.path))}
          >
            <Icon name="archive" size={13} /> Stash
          </button>
          <button
            className="btn btn-cta-primary"
            disabled={accounts.length === 0}
            onClick={() => setShowCreateMR(true)}
          >
            <Icon name="git-pull-request" size={13} /> Create MR
          </button>

          <span className="toolbar-divider" />

          <div className="view-tab-switcher" role="tablist" aria-label="Workspace View">
            <button
              role="tab"
              aria-selected={activeTab === 'graph'}
              className={`view-tab-btn ${activeTab === 'graph' ? 'active' : ''}`}
              onClick={() => setActiveTab('graph')}
              title="Commit Graph (Ctrl/Cmd+1)"
            >
              <Icon name="git-commit" size={13} />
              <span>Graph</span>
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'pipelines'}
              className={`view-tab-btn ${activeTab === 'pipelines' ? 'active' : ''}`}
              onClick={() => setActiveTab('pipelines')}
              title="Pipelines & Environment Versions (Ctrl/Cmd+2)"
            >
              <Icon name="rocket" size={13} />
              <span>Pipelines</span>
              {pipelineBadge.running > 0 ? (
                <span className="tab-live-dot is-running" title={`${pipelineBadge.running} running`} />
              ) : pipelineBadge.failed > 0 ? (
                <span className="tab-live-dot is-failed" title={`${pipelineBadge.failed} recent failed`} />
              ) : null}
            </button>
          </div>
        </div>

        <div className="toolbar-group">
          <button
            className="btn btn-icon"
            onClick={() => void handleToggleThemeBase()}
            title={`Switch to ${activeTheme.base === 'dark' ? 'Light' : 'Dark'} theme (${activeTheme.label})`}
          >
            {activeTheme.base === 'dark' ? <Icon name="sun" size={14} /> : <Icon name="moon" size={14} />}
          </button>
          <button
            className="btn btn-icon"
            disabled={refreshing}
            onClick={() => void handleRefreshAll()}
            title={refreshing ? 'Refreshing Repo & Polling MRs...' : 'Refresh Repo & Poll MRs'}
          >
            <Icon name="refresh" size={14} className={refreshing ? 'spin-icon-ccw' : ''} />
          </button>
          <button
            className="btn btn-icon"
            onClick={() => setShowNotifications(true)}
            title="Notifications"
          >
            <Icon name="bell" size={14} />
            {unreadCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  minWidth: 15,
                  height: 15,
                  padding: '0 4px',
                  borderRadius: 99,
                  background: 'var(--green)',
                  color: 'hsl(var(--primary-foreground))',
                  fontSize: 9.5,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  lineHeight: 1,
                }}
              >
                {unreadCount}
              </span>
            )}
          </button>
          <button
            className="btn btn-icon"
            onClick={() => setShowAccounts(true)}
            title={
              accounts.length > 0
                ? `PAT Connected (${accounts.length} active account${accounts.length === 1 ? '' : 's'})`
                : 'No PAT configured — click to connect'
            }
          >
            <Icon
              name={accounts.length > 0 ? 'plug-connected' : 'plug-connected-x'}
              size={14}
              style={{ color: accounts.length > 0 ? 'var(--green)' : 'var(--amber)' }}
            />
          </button>
          <button
            className="btn btn-icon"
            onClick={() => setShowSettings(true)}
            title="Settings"
          >
            <Icon name="settings" size={14} />
          </button>
          <button
            className={`btn btn-icon ${inspectorOpen ? 'btn-primary' : ''}`}
            onClick={() => setInspectorOpen((v) => !v)}
            title="Toggle Inspector Drawer (Ctrl/Cmd+J)"
          >
            <Icon name="layout-sidebar-right" size={14} />
          </button>
        </div>
      </header>

      {statusBanner && (
        <div
          style={{
            padding: '4px 12px',
            background:
              statusBanner.type === 'error'
                ? 'hsl(var(--danger) / 0.16)'
                : 'hsl(var(--success) / 0.16)',
            color: statusBanner.type === 'error' ? 'var(--red)' : 'var(--green)',
            borderBottom: `1px solid ${
              statusBanner.type === 'error'
                ? 'hsl(var(--danger) / 0.35)'
                : 'hsl(var(--success) / 0.35)'
            }`,
            fontSize: 12,
          }}
        >
          {statusBanner.text}
        </div>
      )}

      {/* 3-Pane Workspace with Collapsible / Resizable Drawers */}
      <main className="workspace">
        {isDrawerMode && (sidebarOpen || inspectorOpen) && (
          <div
            className="drawer-backdrop"
            onClick={() => {
              setSidebarOpen(false);
              setInspectorOpen(false);
            }}
          />
        )}

        <Sidebar
          className={`${isDrawerMode ? 'is-drawer' : ''} ${!sidebarOpen ? 'collapsed' : ''}`}
          style={!isDrawerMode && sidebarOpen ? { width: sidebarWidth } : undefined}
          repo={repo}
          mergeRequests={mergeRequests}
          selectedMRKey={inspectorMode === 'mr' ? selectedMR?.key ?? null : null}
          onCheckout={(branch) =>
            repo && void window.gitpulse.checkoutBranch(repo.path, branch).then(() => loadRepo(repo.path))
          }
          onSelectMR={(mr) => {
            setSelectedMR(mr);
            setInspectorMode('mr');
            if (isDrawerMode) {
              setSidebarOpen(false);
              setInspectorOpen(true);
            }
          }}
          onShowWorkingTree={() => {
            setInspectorMode('working');
            if (isDrawerMode) {
              setSidebarOpen(false);
              setInspectorOpen(true);
            }
          }}
        />

        {!isDrawerMode && sidebarOpen && (
          <div
            className={`pane-resizer ${resizingPane === 'left' ? 'resizing' : ''}`}
            onMouseDown={() => setResizingPane('left')}
            title="Drag to resize sidebar"
          />
        )}

        <section className="graph-pane">
          {activeTab === 'graph' ? (
            <CommitGraph
              rows={repo?.graphRows ?? []}
              selectedHash={inspectorMode === 'commit' ? selectedCommit?.commit.hash ?? null : null}
              onSelectCommit={(row) => {
                setSelectedCommit(row);
                setInspectorMode('commit');
                if (isDrawerMode) setInspectorOpen(true);
              }}
              mergeRequests={mergeRequests}
              onSelectMR={(mr) => {
                setSelectedMR(mr);
                setInspectorMode('mr');
                if (isDrawerMode) setInspectorOpen(true);
              }}
            />
          ) : (
            <PipelinesView
              repo={repo}
              accounts={accounts}
              mergeRequests={mergeRequests}
              onOpenSettings={() => setShowAccounts(true)}
              onStatusChange={setPipelineBadge}
            />
          )}
        </section>

        {!isDrawerMode && inspectorOpen && (
          <div
            className={`pane-resizer ${resizingPane === 'right' ? 'resizing' : ''}`}
            onMouseDown={() => setResizingPane('right')}
            title="Drag to resize inspector"
          />
        )}

        <RightInspector
          className={`${isDrawerMode ? 'is-drawer' : ''} ${!inspectorOpen ? 'collapsed' : ''}`}
          style={!isDrawerMode && inspectorOpen ? { width: inspectorWidth } : undefined}
          mode={inspectorMode}
          repo={repo}
          selectedCommit={selectedCommit}
          selectedMR={selectedMR}
          mergeRequests={mergeRequests}
          onSelectMR={(mr) => {
            setSelectedMR(mr);
            setInspectorMode('mr');
          }}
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

      {showAccounts && (
        <AccountsModal
          accounts={accounts}
          onSave={async (nextAccounts) => {
            const savedAccs = await window.gitpulse.saveAccounts(nextAccounts);
            setAccounts(savedAccs);
            if (savedAccs.length > 0) {
              setStatusBanner({
                type: 'success',
                text: `PAT saved (${savedAccs.length} active account${savedAccs.length === 1 ? '' : 's'}) — polling MRs...`,
              });
              void window.gitpulse.pollMRsNow();
            } else {
              setStatusBanner({ type: 'success', text: 'Accounts saved (no active PATs).' });
            }
            window.setTimeout(() => setStatusBanner((cur) => (cur?.type === 'success' ? null : cur)), 4000);
          }}
          onClose={() => setShowAccounts(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          config={config}
          onSave={async (nextConfig) => {
            const savedCfg = await window.gitpulse.setConfig(nextConfig);
            setConfig(savedCfg);
            setStatusBanner({ type: 'success', text: 'Settings saved.' });
            window.setTimeout(() => setStatusBanner((cur) => (cur?.type === 'success' ? null : cur)), 4000);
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
              setInspectorOpen(true);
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
          <span style={{ color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Icon name="git-branch" size={11} />
            {repo?.currentBranch ?? 'no-branch'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {repo?.remoteUrl && (
              <ProviderIcon provider={parseRemoteUrl(repo.remoteUrl)?.providerHint ?? 'git'} size={12} />
            )}
            {repo?.path ?? 'No repository open'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>{repo ? `${repo.statusFiles.length} changes` : ''}</span>
          <span
            onClick={() => setShowAccounts(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
              color: accounts.length > 0 ? 'var(--green)' : 'var(--amber)',
            }}
            title="Click to manage Personal Access Tokens"
          >
            <Icon name="key" size={11} />
            {accounts.length > 0
              ? `${accounts.length} PAT active`
              : 'No PAT configured'}
          </span>
          <span style={{ color: 'var(--green)' }}>
            {mergeRequests.filter((m) => m.readyToMerge).length} ready to merge
          </span>
          {Math.abs((config.uiScale ?? 1.1) - 1.1) > 0.005 && (
            <span
              onClick={() => setShowSettings(true)}
              style={{ cursor: 'pointer', color: 'var(--accent)' }}
              title="UI / Font Scale (Ctrl+= / Ctrl+- / Ctrl+0)"
            >
              {Math.round((config.uiScale ?? 1.1) * 100)}%
            </span>
          )}
          <span style={{ color: 'var(--text-secondary)' }}>{activeTheme.label}</span>
        </div>
      </footer>
    </div>
  );
};
