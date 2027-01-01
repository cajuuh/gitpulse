import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  parseRemoteUrl,
  type AccountConfig,
  type EnvironmentDeployment,
  type EnvironmentTier,
  type MergeRequest,
  type PipelineJob,
  type PipelineRun,
  type PipelineStatus,
  type ProjectPipelinesOverview,
} from '@gitpulse/core';
import type { RepoSnapshot } from '../../main/git.js';
import { Icon, ProviderIcon, type IconName } from './Icon.js';

interface PipelinesViewProps {
  repo: RepoSnapshot | null;
  accounts: AccountConfig[];
  mergeRequests: MergeRequest[];
  onOpenSettings: () => void;
  onStatusChange?: (summary: { running: number; failed: number }) => void;
}

function formatRelativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'just now';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

function formatDuration(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec)) return '—';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function statusMeta(status: PipelineStatus): {
  label: string;
  icon: IconName;
  color: string;
  bg: string;
  border: string;
  spin?: boolean;
} {
  switch (status) {
    case 'success':
      return {
        label: 'Passed',
        icon: 'circle-check',
        color: 'var(--green)',
        bg: 'hsl(var(--success) / 0.14)',
        border: 'hsl(var(--success) / 0.35)',
      };
    case 'failed':
      return {
        label: 'Failed',
        icon: 'circle-x',
        color: 'var(--red)',
        bg: 'hsl(var(--danger) / 0.14)',
        border: 'hsl(var(--danger) / 0.35)',
      };
    case 'running':
      return {
        label: 'Running',
        icon: 'loader-2',
        color: 'var(--accent)',
        bg: 'hsl(var(--primary) / 0.15)',
        border: 'hsl(var(--primary) / 0.4)',
        spin: true,
      };
    case 'pending':
      return {
        label: 'Pending',
        icon: 'clock',
        color: 'var(--amber)',
        bg: 'hsl(var(--warning) / 0.14)',
        border: 'hsl(var(--warning) / 0.35)',
      };
    case 'canceled':
      return {
        label: 'Canceled',
        icon: 'ban',
        color: 'var(--text-muted)',
        bg: 'var(--bg-hover)',
        border: 'var(--border)',
      };
    default:
      return {
        label: 'Unknown',
        icon: 'clock',
        color: 'var(--text-muted)',
        bg: 'var(--bg-hover)',
        border: 'var(--border)',
      };
  }
}

const TIER_CONFIG: Record<
  'dev' | 'uat' | 'prod',
  {
    title: string;
    subtitle: string;
    accent: string;
    glow: string;
    badgeBg: string;
    icon: IconName;
  }
> = {
  dev: {
    title: 'DEV',
    subtitle: 'Development',
    accent: 'var(--accent)',
    glow: 'hsl(var(--primary) / 0.16)',
    badgeBg: 'hsl(var(--primary) / 0.18)',
    icon: 'bolt',
  },
  uat: {
    title: 'UAT',
    subtitle: 'Staging / Pre-Prod',
    accent: 'var(--purple)',
    glow: 'rgba(210, 163, 248, 0.16)',
    badgeBg: 'rgba(210, 163, 248, 0.18)',
    icon: 'layers-linked',
  },
  prod: {
    title: 'PROD',
    subtitle: 'Production',
    accent: 'var(--green)',
    glow: 'hsl(var(--success) / 0.16)',
    badgeBg: 'hsl(var(--success) / 0.18)',
    icon: 'rocket',
  },
};

function resolveDefaultTarget(
  repo: RepoSnapshot | null,
  accounts: AccountConfig[],
  mergeRequests: MergeRequest[],
): { accountId: string; projectId: string } {
  const parsed = repo ? parseRemoteUrl(repo.remoteUrl) : null;
  if (parsed) {
    const hostMatch = accounts.find((a) => {
      try {
        return new URL(a.baseUrl).hostname.toLowerCase() === parsed.host.toLowerCase();
      } catch {
        return false;
      }
    });
    const providerMatch =
      hostMatch ??
      accounts.find((a) => a.provider === parsed.providerHint) ??
      accounts[0];
    if (providerMatch) {
      return { accountId: providerMatch.id, projectId: parsed.projectPath };
    }
  }
  if (mergeRequests.length > 0) {
    return {
      accountId: mergeRequests[0].accountId,
      projectId: mergeRequests[0].projectId,
    };
  }
  return { accountId: accounts[0]?.id ?? '', projectId: '' };
}

export const PipelinesView: React.FC<PipelinesViewProps> = ({
  repo,
  accounts,
  mergeRequests,
  onOpenSettings,
  onStatusChange,
}) => {
  const defaults = useMemo(
    () => resolveDefaultTarget(repo, accounts, mergeRequests),
    [repo, accounts, mergeRequests],
  );

  const [accountId, setAccountId] = useState(defaults.accountId);
  const [projectId, setProjectId] = useState(defaults.projectId);
  const [projectDraft, setProjectDraft] = useState(defaults.projectId);

  useEffect(() => {
    setAccountId(defaults.accountId);
    setProjectId(defaults.projectId);
    setProjectDraft(defaults.projectId);
  }, [defaults.accountId, defaults.projectId]);

  const [overview, setOverview] = useState<ProjectPipelinesOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all' | PipelineStatus>('all');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Expanded pipeline jobs cache
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [jobsByPipeline, setJobsByPipeline] = useState<Record<string, PipelineJob[]>>({});
  const [jobsLoadingId, setJobsLoadingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    if (!accountId || !projectId.trim()) {
      setOverview(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await window.gitpulse.getPipelinesOverview(accountId, projectId.trim(), 30);
      setOverview(data);
      if (onStatusChange) {
        const running = data.pipelines.filter((p) => p.status === 'running').length;
        const failed = data.pipelines.slice(0, 5).filter((p) => p.status === 'failed').length;
        onStatusChange({ running, failed });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [accountId, projectId, onStatusChange]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  // Auto-poll every 12s when a pipeline is running, otherwise every 45s
  useEffect(() => {
    if (!accountId || !projectId.trim()) return;
    const hasRunning = overview?.pipelines.some((p) => p.status === 'running' || p.status === 'pending');
    const interval = window.setInterval(() => {
      void fetchOverview();
    }, hasRunning ? 12000 : 45000);
    return () => window.clearInterval(interval);
  }, [accountId, projectId, overview, fetchOverview]);

  const handleCopy = (key: string, text: string) => {
    void window.gitpulse.copyText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
  };

  const handleToggleExpand = async (pipeline: PipelineRun) => {
    if (expandedId === pipeline.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(pipeline.id);
    if (!jobsByPipeline[pipeline.id]) {
      setJobsLoadingId(pipeline.id);
      try {
        const jobs = await window.gitpulse.getPipelineJobs(accountId, projectId.trim(), pipeline.id);
        setJobsByPipeline((prev) => ({ ...prev, [pipeline.id]: jobs }));
      } catch {
        setJobsByPipeline((prev) => ({ ...prev, [pipeline.id]: [] }));
      } finally {
        setJobsLoadingId(null);
      }
    }
  };

  const handleRetry = async (e: React.MouseEvent, pipeline: PipelineRun) => {
    e.stopPropagation();
    setRetryingId(pipeline.id);
    try {
      await window.gitpulse.retryPipeline(accountId, projectId.trim(), pipeline.id);
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetryingId(null);
    }
  };

  // Canonical tiers for the top Radar
  const tierCards = useMemo(() => {
    const envs = overview?.environments ?? [];
    const pickTier = (tier: EnvironmentTier): EnvironmentDeployment | null =>
      envs.find((e) => e.tier === tier) ?? null;

    return {
      dev: pickTier('dev'),
      uat: pickTier('uat'),
      prod: pickTier('prod'),
      others: envs.filter((e) => e.tier === 'other'),
    };
  }, [overview]);

  const knownProjects = useMemo(() => {
    const set = new Set<string>();
    if (defaults.projectId) set.add(defaults.projectId);
    for (const mr of mergeRequests) {
      if (mr.accountId === accountId) set.add(mr.projectId);
    }
    return Array.from(set);
  }, [defaults.projectId, mergeRequests, accountId]);

  const uniqueBranches = useMemo(() => {
    const set = new Set<string>();
    for (const p of overview?.pipelines ?? []) {
      if (p.ref) set.add(p.ref);
    }
    return Array.from(set);
  }, [overview]);

  const statusCounts = useMemo(() => {
    const list = overview?.pipelines ?? [];
    return {
      all: list.length,
      running: list.filter((p) => p.status === 'running' || p.status === 'pending').length,
      success: list.filter((p) => p.status === 'success').length,
      failed: list.filter((p) => p.status === 'failed').length,
      canceled: list.filter((p) => p.status === 'canceled').length,
    };
  }, [overview]);

  const filteredPipelines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (overview?.pipelines ?? []).filter((p) => {
      if (statusFilter === 'running') {
        if (p.status !== 'running' && p.status !== 'pending') return false;
      } else if (statusFilter !== 'all' && p.status !== statusFilter) {
        return false;
      }
      if (branchFilter !== 'all' && p.ref !== branchFilter) return false;
      if (q) {
        const tags = (overview?.tagsBySha[p.sha] ?? []).join(' ').toLowerCase();
        const hay = `${p.ref} ${p.sha} ${p.iid ?? ''} ${p.name ?? ''} ${p.actor?.name ?? ''} ${p.actor?.username ?? ''} ${tags}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview, statusFilter, branchFilter, searchQuery]);

  if (accounts.length === 0) {
    return (
      <div className="pipelines-empty-state">
        <div className="pipelines-empty-card">
          <div className="pipelines-empty-icon">
            <Icon name="rocket" size={28} />
          </div>
          <h3>Connect a GitLab or GitHub PAT</h3>
          <p>
            Configure a Personal Access Token in Settings to stream live CI/CD pipelines and track
            what version is deployed on <strong>DEV</strong>, <strong>UAT</strong>, and{' '}
            <strong>PROD</strong>.
          </p>
          <button className="btn btn-cta-primary" onClick={onOpenSettings}>
            <Icon name="key" size={14} /> Open Settings
          </button>
        </div>
      </div>
    );
  }

  const activeAccount = accounts.find((a) => a.id === accountId);

  const renderTierCard = (tier: 'dev' | 'uat' | 'prod', dep: EnvironmentDeployment | null) => {
    const cfg = TIER_CONFIG[tier];
    const st = dep ? statusMeta(dep.status) : null;

    // Drift / comparison text
    let driftLabel: string | null = null;
    let driftTone: 'sync' | 'ahead' | 'neutral' = 'neutral';
    if (dep) {
      if (tier === 'dev' && tierCards.uat) {
        if (dep.sha === tierCards.uat.sha) {
          driftLabel = 'In sync with UAT';
          driftTone = 'sync';
        } else {
          driftLabel = 'Ahead of UAT';
          driftTone = 'ahead';
        }
      } else if (tier === 'uat' && tierCards.prod) {
        if (dep.sha === tierCards.prod.sha) {
          driftLabel = 'In sync with PROD';
          driftTone = 'sync';
        } else {
          driftLabel = 'Ahead of PROD';
          driftTone = 'ahead';
        }
      } else if (tier === 'prod' && tierCards.uat && tierCards.dev) {
        if (dep.sha === tierCards.uat.sha && dep.sha === tierCards.dev.sha) {
          driftLabel = 'All tiers aligned';
          driftTone = 'sync';
        }
      }
    }

    return (
      <div
        key={tier}
        className={`env-card ${dep ? 'has-deployment' : 'is-empty'}`}
        style={{ '--tier-accent': cfg.accent, '--tier-glow': cfg.glow } as React.CSSProperties}
      >
        <div className="env-card-top">
          <div className="env-tier-identity">
            <span
              className="env-tier-badge"
              style={{ color: cfg.accent, background: cfg.badgeBg, borderColor: cfg.glow }}
            >
              <Icon name={cfg.icon} size={12} />
              {cfg.title}
            </span>
            <span className="env-tier-sub">
              {dep ? dep.environmentName : cfg.subtitle}
            </span>
          </div>

          {dep ? (
            <span
              className="env-source-pill"
              title={
                dep.source === 'environment'
                  ? 'Reported directly by provider Environments/Deployments API'
                  : dep.source === 'job'
                    ? `Detected from deploy job: ${dep.environmentName}`
                    : 'Inferred from latest matching branch/tag pipeline'
              }
            >
              {dep.source === 'environment' ? 'LIVE ENV' : dep.source === 'job' ? 'DEPLOY JOB' : 'BRANCH'}
            </span>
          ) : (
            <span className="env-source-pill">NO SIGNAL</span>
          )}
        </div>

        {dep && st ? (
          <>
            <div className="env-version-row">
              <button
                className="env-version-pill mono"
                onClick={() => handleCopy(`env-${tier}`, dep.version)}
                title={`Click to copy version (${dep.version})`}
              >
                {dep.tag && <Icon name="tag" size={13} style={{ color: cfg.accent }} />}
                <span>{dep.version}</span>
                <Icon
                  name={copiedKey === `env-${tier}` ? 'check' : 'copy'}
                  size={11}
                  style={{ opacity: 0.65 }}
                />
              </button>

              <span
                className="env-status-pill"
                style={{ color: st.color, background: st.bg, borderColor: st.border }}
              >
                <Icon name={st.icon} size={11} className={st.spin ? 'spin-icon' : ''} />
                {st.label}
              </span>
            </div>

            <div className="env-meta-row mono">
              <span className="env-ref-chip" title={`Ref: ${dep.ref}`}>
                <Icon name="git-branch" size={11} />
                {dep.ref}
              </span>
              <button
                className="env-sha-btn mono"
                onClick={() => handleCopy(`sha-${tier}`, dep.sha)}
                title={`Copy full SHA: ${dep.sha}`}
              >
                {copiedKey === `sha-${tier}` ? 'copied' : dep.sha.slice(0, 7)}
              </button>
              {driftLabel && (
                <span className={`env-drift-pill is-${driftTone}`}>{driftLabel}</span>
              )}
            </div>

            <div className="env-card-footer">
              <div className="env-actor">
                {dep.deployedBy?.avatarUrl ? (
                  <img src={dep.deployedBy.avatarUrl} alt="" className="env-avatar" />
                ) : (
                  <span className="env-avatar-fallback">
                    {(dep.deployedBy?.name ?? '?').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="env-actor-name">
                  {dep.deployedBy?.name ?? dep.deployedBy?.username ?? 'CI/CD'}
                </span>
                <span className="env-time">· {formatRelativeTime(dep.deployedAt)}</span>
              </div>

              <div className="env-actions">
                {dep.externalUrl && (
                  <button
                    className="btn btn-icon"
                    style={{ height: 22, width: 22 }}
                    onClick={() => void window.gitpulse.openExternal(dep.externalUrl!)}
                    title={`Open ${dep.environmentName} URL`}
                  >
                    <Icon name="external-link" size={11} />
                  </button>
                )}
                {(dep.pipelineUrl || dep.webUrl) && (
                  <button
                    className="btn btn-icon"
                    style={{ height: 22, width: 22 }}
                    onClick={() => void window.gitpulse.openExternal((dep.pipelineUrl ?? dep.webUrl)!)}
                    title="View deployment / pipeline in browser"
                  >
                    <Icon name="terminal-2" size={11} />
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="env-empty-body">
            <span>No deployment or matching {cfg.title} branch pipeline found</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="pipelines-view">
      {/* Top Project & Account Context Bar */}
      <div className="pipelines-topbar">
        <div className="pipelines-topbar-left">
          <div className="pipelines-title-group">
            <Icon name="activity" size={15} style={{ color: 'var(--accent)' }} />
            <span className="pipelines-title">Release Radar & Pipelines</span>
          </div>

          <div className="pipelines-project-picker">
            <select
              className="select"
              style={{ height: 26, fontSize: 11.5, padding: '2px 8px', width: 'auto', minWidth: 130 }}
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.provider})
                </option>
              ))}
            </select>

            <form
              className="pipelines-project-form"
              onSubmit={(e) => {
                e.preventDefault();
                setProjectId(projectDraft);
              }}
            >
              <ProviderIcon provider={activeAccount?.provider ?? 'git'} size={13} />
              <input
                className="pipelines-project-input mono"
                list="gitpulse-known-projects"
                value={projectDraft}
                onChange={(e) => setProjectDraft(e.target.value)}
                placeholder="group/repo or owner/repo"
              />
              <datalist id="gitpulse-known-projects">
                {knownProjects.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              {projectDraft !== projectId && (
                <button type="submit" className="btn btn-primary" style={{ height: 24, fontSize: 11, padding: '0 8px' }}>
                  Load
                </button>
              )}
            </form>
          </div>
        </div>

        <div className="pipelines-topbar-right">
          {overview?.fetchedAt && (
            <span className="pipelines-updated-at mono">
              Updated {formatRelativeTime(overview.fetchedAt)}
            </span>
          )}
          <button
            className="btn"
            style={{ height: 26, fontSize: 11.5 }}
            disabled={loading || !projectId}
            onClick={() => void fetchOverview()}
          >
            <Icon name="refresh" size={12} className={loading ? 'spin-icon' : ''} />
            {loading ? 'Syncing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="pipelines-error-banner">
          <Icon name="alert-triangle" size={14} />
          <span>{error}</span>
        </div>
      )}

      <div className="pipelines-scroll">
        {/* Section 1: DEV -> UAT -> PROD Release Radar */}
        <section className="env-radar-section">
          <div className="section-label-row">
            <span className="section-label">
              <Icon name="server" size={12} /> ENVIRONMENT VERSIONS
            </span>
            <span className="section-hint">
              Live deployed tags & commits across DEV, UAT, and PROD
            </span>
          </div>

          <div className="env-radar-grid">
            {renderTierCard('dev', tierCards.dev)}
            <div className="env-flow-connector" aria-hidden="true">
              <Icon name="arrow-right" size={16} />
            </div>
            {renderTierCard('uat', tierCards.uat)}
            <div className="env-flow-connector" aria-hidden="true">
              <Icon name="arrow-right" size={16} />
            </div>
            {renderTierCard('prod', tierCards.prod)}
          </div>

          {tierCards.others.length > 0 && (
            <div className="env-others-strip">
              <span className="env-others-label">Other environments:</span>
              {tierCards.others.map((env) => {
                const st = statusMeta(env.status);
                return (
                  <span key={env.id} className="env-other-chip mono">
                    <span className="env-other-dot" style={{ background: st.color }} />
                    <strong>{env.environmentName}</strong>
                    <span style={{ color: 'var(--text-secondary)' }}>{env.version}</span>
                    <span style={{ color: 'var(--text-muted)' }}>({formatRelativeTime(env.deployedAt)})</span>
                  </span>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Pipeline Runs Stream */}
        <section className="pipeline-runs-section">
          <div className="pipeline-filters-bar">
            <div className="pipeline-status-tabs">
              {(
                [
                  { id: 'all', label: 'All', count: statusCounts.all },
                  { id: 'running', label: 'Running', count: statusCounts.running },
                  { id: 'success', label: 'Passed', count: statusCounts.success },
                  { id: 'failed', label: 'Failed', count: statusCounts.failed },
                  { id: 'canceled', label: 'Canceled', count: statusCounts.canceled },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  className={`pipeline-filter-pill ${statusFilter === tab.id ? 'active' : ''}`}
                  onClick={() => setStatusFilter(tab.id)}
                >
                  <span>{tab.label}</span>
                  <span className="pill-count mono">{tab.count}</span>
                </button>
              ))}
            </div>

            <div className="pipeline-search-controls">
              <select
                className="select"
                style={{ height: 26, fontSize: 11.5, padding: '2px 8px', width: 145 }}
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
              >
                <option value="all">All branches</option>
                {uniqueBranches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>

              <div className="pipeline-search-wrap">
                <Icon name="search" size={12} style={{ color: 'var(--text-muted)' }} />
                <input
                  className="pipeline-search-input"
                  placeholder="Filter branch, SHA, tag, author..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    className="pipeline-search-clear"
                    onClick={() => setSearchQuery('')}
                    title="Clear filter"
                  >
                    <Icon name="x" size={11} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {loading && !overview ? (
            <div className="pipelines-loading">
              <Icon name="loader-2" size={18} className="spin-icon" />
              <span>Fetching pipelines & environments...</span>
            </div>
          ) : filteredPipelines.length === 0 ? (
            <div className="pipelines-none">
              <Icon name="terminal-2" size={20} style={{ opacity: 0.5 }} />
              <span>No pipelines match your current filter.</span>
            </div>
          ) : (
            <div className="pipeline-list">
              {filteredPipelines.map((p) => {
                const st = statusMeta(p.status);
                const isExpanded = expandedId === p.id;
                const jobs = jobsByPipeline[p.id];
                const isLoadingJobs = jobsLoadingId === p.id;
                const commitTags = overview?.tagsBySha[p.sha] ?? [];

                // Group jobs by stage
                const stages: Array<{ stage: string; jobs: PipelineJob[] }> = [];
                if (jobs) {
                  const stageMap = new Map<string, PipelineJob[]>();
                  for (const j of jobs) {
                    const list = stageMap.get(j.stage) ?? [];
                    list.push(j);
                    stageMap.set(j.stage, list);
                  }
                  for (const [stage, list] of stageMap.entries()) {
                    stages.push({ stage, jobs: list });
                  }
                }

                return (
                  <div
                    key={p.id}
                    className={`pipeline-row-card ${isExpanded ? 'is-expanded' : ''}`}
                  >
                    <div
                      className="pipeline-row-main"
                      onClick={() => void handleToggleExpand(p)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleToggleExpand(p);
                        }
                      }}
                    >
                      <div className="pipeline-row-left">
                        <span
                          className="pipeline-status-badge"
                          style={{ color: st.color, background: st.bg, borderColor: st.border }}
                        >
                          <Icon name={st.icon} size={13} className={st.spin ? 'spin-icon' : ''} />
                          <span>{st.label}</span>
                        </span>

                        <span className="pipeline-id mono">
                          #{p.iid ?? p.id}
                        </span>

                        {p.name && <span className="pipeline-name">{p.name}</span>}

                        <span className="pipeline-ref-pill mono">
                          <Icon name="git-branch" size={11} />
                          {p.ref}
                        </span>

                        <button
                          className="pipeline-sha-btn mono"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopy(`p-${p.id}`, p.sha);
                          }}
                          title={`Copy commit SHA: ${p.sha}`}
                        >
                          {copiedKey === `p-${p.id}` ? 'copied' : p.sha.slice(0, 7)}
                        </button>

                        {commitTags.slice(0, 2).map((tag) => (
                          <span key={tag} className="pipeline-tag-pill mono">
                            <Icon name="tag" size={10} />
                            {tag}
                          </span>
                        ))}
                      </div>

                      <div className="pipeline-row-right">
                        {p.source && <span className="pipeline-trigger-pill">{p.source}</span>}

                        {p.actor && (
                          <span className="pipeline-actor" title={p.actor.name}>
                            {p.actor.avatarUrl ? (
                              <img src={p.actor.avatarUrl} alt="" className="env-avatar" />
                            ) : (
                              <span className="env-avatar-fallback">
                                {p.actor.name.slice(0, 1).toUpperCase()}
                              </span>
                            )}
                            <span className="pipeline-actor-name">{p.actor.username}</span>
                          </span>
                        )}

                        {p.durationSec !== undefined && (
                          <span className="pipeline-duration mono" title="Duration">
                            <Icon name="clock" size={11} />
                            {formatDuration(p.durationSec)}
                          </span>
                        )}

                        <span className="pipeline-time mono" title={p.updatedAt}>
                          {formatRelativeTime(p.updatedAt)}
                        </span>

                        {(p.status === 'failed' || p.status === 'canceled') && (
                          <button
                            className="btn"
                            style={{ height: 22, padding: '0 7px', fontSize: 11 }}
                            disabled={retryingId === p.id}
                            onClick={(e) => void handleRetry(e, p)}
                            title="Retry pipeline"
                          >
                            <Icon
                              name="rotate"
                              size={11}
                              className={retryingId === p.id ? 'spin-icon' : ''}
                            />
                            Retry
                          </button>
                        )}

                        <button
                          className="btn btn-icon"
                          style={{ height: 22, width: 22 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            void window.gitpulse.openExternal(p.webUrl);
                          }}
                          title="Open pipeline in browser"
                        >
                          <Icon name="external-link" size={11} />
                        </button>

                        <Icon
                          name={isExpanded ? 'chevron-down' : 'chevron-right'}
                          size={13}
                          style={{ color: 'var(--text-muted)' }}
                        />
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pipeline-jobs-drawer">
                        {isLoadingJobs ? (
                          <div className="pipeline-jobs-loading">
                            <Icon name="loader-2" size={13} className="spin-icon" />
                            <span>Loading stages & jobs...</span>
                          </div>
                        ) : stages.length === 0 ? (
                          <div className="pipeline-jobs-empty">
                            No individual job records returned for this pipeline.
                          </div>
                        ) : (
                          <div className="pipeline-stages-flow">
                            {stages.map((stGroup, idx) => (
                              <React.Fragment key={stGroup.stage}>
                                {idx > 0 && (
                                  <div className="stage-connector" aria-hidden="true">
                                    <Icon name="chevron-right" size={13} />
                                  </div>
                                )}
                                <div className="pipeline-stage-col">
                                  <div className="pipeline-stage-name mono">{stGroup.stage}</div>
                                  <div className="pipeline-stage-jobs">
                                    {stGroup.jobs.map((job) => {
                                      const jMeta = statusMeta(job.status);
                                      return (
                                        <button
                                          key={job.id}
                                          className="pipeline-job-pill"
                                          style={{ borderColor: jMeta.border }}
                                          onClick={() =>
                                            job.webUrl && void window.gitpulse.openExternal(job.webUrl)
                                          }
                                          title={`${job.name} (${jMeta.label})${job.durationSec !== undefined ? ` · ${formatDuration(job.durationSec)}` : ''}`}
                                        >
                                          <Icon
                                            name={jMeta.icon}
                                            size={12}
                                            className={jMeta.spin ? 'spin-icon' : ''}
                                            style={{ color: jMeta.color }}
                                          />
                                          <span className="pipeline-job-name">{job.name}</span>
                                          {job.durationSec !== undefined && (
                                            <span className="pipeline-job-dur mono">
                                              {formatDuration(job.durationSec)}
                                            </span>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
