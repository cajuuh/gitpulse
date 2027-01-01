import React, { useEffect, useState } from 'react';
import { Icon, ProviderIcon } from './Icon.js';
import {
  getThemesByBase,
  parseRemoteUrl,
  type AccountConfig,
  type MergeRequest,
  type NotificationEvent,
  type ProviderType,
  type ProviderUser,
  type ThemeId,
  type ThemeMode,
} from '@gitpulse/core';
import type { RepoSnapshot } from '../../main/git.js';
import type { AppConfig } from '../../main/store.js';

export const CreateMRModal: React.FC<{
  repo: RepoSnapshot | null;
  accounts: AccountConfig[];
  onClose: () => void;
  onCreated: (mr: MergeRequest) => void;
}> = ({ repo, accounts, onClose, onCreated }) => {
  const parsed = repo ? parseRemoteUrl(repo.remoteUrl) : null;
  const defaultAccount =
    accounts.find((a) => a.provider === parsed?.providerHint) ?? accounts[0];

  const [accountId, setAccountId] = useState(defaultAccount?.id ?? '');
  const [projectId, setProjectId] = useState(parsed?.projectPath ?? '');
  const [sourceBranch, setSourceBranch] = useState(repo?.currentBranch ?? '');
  const [targetBranch, setTargetBranch] = useState('develop');
  const [title, setTitle] = useState(repo?.currentBranch ? `feat: ${repo.currentBranch}` : '');
  const [description, setDescription] = useState('');
  const [draft, setDraft] = useState(false);
  const [members, setMembers] = useState<ProviderUser[]>([]);
  const [reviewerIds, setReviewerIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!accountId || !projectId) return;
    window.gitpulse
      .listProjectMembers(accountId, projectId)
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [accountId, projectId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const mr = await window.gitpulse.createMR(accountId, {
        projectId,
        sourceBranch,
        targetBranch,
        title,
        description,
        draft,
        reviewerIds,
      });
      onCreated(mr);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <span>Create Merge / Pull Request</span>
          <span style={{ cursor: 'pointer', display: 'inline-flex' }} onClick={onClose}>
            <Icon name="x" size={16} />
          </span>
        </div>
        <form className="modal-body" onSubmit={(e) => void handleSubmit(e)}>
          {error && <div className="badge badge-failed">{error}</div>}
          <label>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Account</div>
            <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.provider})
                </option>
              ))}
            </select>
          </label>
          <label>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>
              Project Path (e.g. group/repo or owner/repo)
            </div>
            <input className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)} required />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Source Branch</div>
              <input className="input" value={sourceBranch} onChange={(e) => setSourceBranch(e.target.value)} required />
            </label>
            <label>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Target Branch</div>
              <input className="input" value={targetBranch} onChange={(e) => setTargetBranch(e.target.value)} required />
            </label>
          </div>
          <label>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Title</div>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </label>
          <label>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>Description</div>
            <textarea className="textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>
              Tag Reviewers ({reviewerIds.length} selected)
            </div>
            <div style={{ maxHeight: 110, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, padding: 6 }}>
              {members.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No members loaded yet.</div>}
              {members.map((m) => {
                const selected = reviewerIds.includes(m.id);
                return (
                  <div
                    key={m.id}
                    onClick={() =>
                      setReviewerIds((prev) =>
                        selected ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                      )
                    }
                    style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 6px', cursor: 'pointer', fontSize: 12 }}
                  >
                    <span>{m.name} (@{m.username})</span>
                    {selected && <Icon name="check" size={13} style={{ color: 'var(--green)' }} />}
                  </div>
                );
              })}
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
            Create as Draft
          </label>
          <button type="submit" className="btn btn-primary" style={{ justifyContent: 'center' }} disabled={busy}>
            {busy ? 'Creating...' : 'Create MR / PR'}
          </button>
        </form>
      </div>
    </div>
  );
};

export const AccountsModal: React.FC<{
  accounts: AccountConfig[];
  onSave: (accounts: AccountConfig[]) => Promise<void>;
  onClose: () => void;
}> = ({ accounts: initialAccounts, onSave, onClose }) => {
  const [accounts, setAccounts] = useState<AccountConfig[]>(initialAccounts);
  const [provider, setProvider] = useState<ProviderType>('gitlab');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://gitlab.com');
  const [token, setToken] = useState('');
  const [accountFeedback, setAccountFeedback] = useState<{ type: 'error' | 'ready'; text: string } | null>(null);

  const addAccount = () => {
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      setAccountFeedback({ type: 'error', text: 'Paste a Personal Access Token before clicking Add.' });
      return;
    }
    const label = name.trim() || (provider === 'gitlab' ? 'GitLab' : 'GitHub');
    setAccounts((prev) => [
      ...prev,
      {
        id: `${provider}-${Date.now()}`,
        name: label,
        provider,
        baseUrl: baseUrl.trim(),
        token: trimmedToken,
      },
    ]);
    setName('');
    setToken('');
    setAccountFeedback({
      type: 'ready',
      text: `Added "${label}" PAT — click Save below to persist and poll MRs.`,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Connected Accounts (PAT)</span>
          <span style={{ cursor: 'pointer', display: 'inline-flex' }} onClick={onClose}>
            <Icon name="x" size={16} />
          </span>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ fontWeight: 600, fontSize: 12 }}>Connected Accounts (Encrypted in OS Keychain)</div>
            <span className={`badge ${accounts.length > 0 ? 'badge-ready' : 'badge-review'}`}>
              <Icon name="key" size={11} />
              {accounts.length > 0 ? `${accounts.length} PAT Active` : 'No PAT'}
            </span>
          </div>

          {accounts.length === 0 && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 6,
                background: 'var(--bg-canvas)',
                border: '1px dashed var(--border)',
                fontSize: 11.5,
                color: 'var(--text-muted)',
              }}
            >
              No Personal Access Token configured yet. Add a GitLab or GitHub PAT below to fetch MRs and notifications.
            </div>
          )}

          {accounts.map((a) => {
            const masked = a.token.length >= 4 ? `••••${a.token.slice(-4)}` : '••••';
            return (
              <div
                key={a.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 10px',
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  gap: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <ProviderIcon provider={a.provider} size={14} />
                      {a.name} ({a.provider})
                    </span>
                    <span className="badge badge-ready">
                      <Icon name="shield-check" size={10} /> PAT Active ({masked})
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                    {a.baseUrl} {a.username ? `• @${a.username}` : ''}
                  </div>
                </div>
                <span
                  style={{ cursor: 'pointer', color: 'var(--red)', flexShrink: 0, display: 'inline-flex' }}
                  onClick={() => {
                    setAccounts((prev) => prev.filter((x) => x.id !== a.id));
                    setAccountFeedback({ type: 'ready', text: `Removed "${a.name}" — click Save to apply.` });
                  }}
                >
                  <Icon name="trash" size={14} />
                </span>
              </div>
            );
          })}

          {accountFeedback && (
            <div className={`badge ${accountFeedback.type === 'error' ? 'badge-failed' : 'badge-ready'}`} style={{ padding: '4px 8px' }}>
              {accountFeedback.text}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <select
              className="select"
              value={provider}
              onChange={(e) => {
                const p = e.target.value as ProviderType;
                setProvider(p);
                setBaseUrl(p === 'gitlab' ? 'https://gitlab.com' : 'https://api.github.com');
              }}
            >
              <option value="gitlab">GitLab (Cloud / Self-Hosted)</option>
              <option value="github">GitHub (Cloud / Enterprise)</option>
            </select>
            <input className="input" placeholder="Account label (e.g. Company)" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <input className="input" placeholder="Base URL" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" type="password" placeholder="Personal Access Token" value={token} onChange={(e) => setToken(e.target.value)} />
            <button className="btn" onClick={addAccount}><Icon name="plus" size={13} /> Add</button>
          </div>

          <button
            className="btn btn-primary"
            style={{ justifyContent: 'center' }}
            onClick={async () => {
              await onSave(accounts);
              onClose();
            }}
          >
            Save Accounts
          </button>
        </div>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC<{
  config: AppConfig;
  onSave: (config: AppConfig) => Promise<void>;
  onClose: () => void;
}> = ({ config: initialConfig, onSave, onClose }) => {
  const [config, setConfig] = useState<AppConfig>(initialConfig);

  const handleClose = () => {
    window.gitpulse.setZoomFactor(initialConfig.uiScale ?? 1.1);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={handleClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Settings</span>
          <span style={{ cursor: 'pointer', display: 'inline-flex' }} onClick={handleClose}>
            <Icon name="x" size={16} />
          </span>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 600, fontSize: 12 }}>Appearance & Theme (gitmoire)</div>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
              <span>Theme Mode</span>
              <select
                className="select"
                style={{ width: 170 }}
                value={config.themeMode ?? 'system'}
                onChange={(e) => setConfig({ ...config, themeMode: e.target.value as ThemeMode })}
              >
                <option value="system">System (Auto Light/Dark)</option>
                <option value="dark">Always Dark</option>
                <option value="light">Always Light</option>
              </select>
            </label>

            <div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 5 }}>Dark Theme</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                {getThemesByBase('dark').map((t) => {
                  const selected = (config.darkTheme ?? 'dark-magic') === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className="btn"
                      onClick={() => setConfig({ ...config, darkTheme: t.id as ThemeId })}
                      style={{
                        justifyContent: 'space-between',
                        padding: '5px 7px',
                        fontSize: 11,
                        borderColor: selected ? 'var(--accent)' : undefined,
                        background: selected ? 'hsl(var(--primary) / 0.14)' : undefined,
                      }}
                    >
                      <span>{t.label}</span>
                      <span style={{ display: 'inline-flex', gap: 2 }}>
                        {t.swatch.dots.map((dot, idx) => (
                          <span key={idx} style={{ width: 6, height: 6, borderRadius: 99, background: dot }} />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 5 }}>Light Theme</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {getThemesByBase('light').map((t) => {
                  const selected = (config.lightTheme ?? 'dark-magic-light') === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className="btn"
                      onClick={() => setConfig({ ...config, lightTheme: t.id as ThemeId })}
                      style={{
                        justifyContent: 'space-between',
                        padding: '5px 7px',
                        fontSize: 11,
                        borderColor: selected ? 'var(--accent)' : undefined,
                        background: selected ? 'hsl(var(--primary) / 0.14)' : undefined,
                      }}
                    >
                      <span>{t.label}</span>
                      <span style={{ display: 'inline-flex', gap: 2 }}>
                        {t.swatch.dots.map((dot, idx) => (
                          <span key={idx} style={{ width: 6, height: 6, borderRadius: 99, background: dot }} />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12 }}>Font & UI Scale (Accessibility)</span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-icon"
                    title="Decrease font size (Ctrl+-)"
                    onClick={() => {
                      const next = Math.round(Math.max(0.85, (config.uiScale ?? 1.1) - 0.1) * 100) / 100;
                      setConfig({ ...config, uiScale: next });
                      window.gitpulse.setZoomFactor(next);
                    }}
                  >
                    <Icon name="minus" size={12} />
                  </button>
                  <span className="mono" style={{ minWidth: 44, textAlign: 'center', fontSize: 12, fontWeight: 600 }}>
                    {Math.round((config.uiScale ?? 1.1) * 100)}%
                  </span>
                  <button
                    type="button"
                    className="btn btn-icon"
                    title="Increase font size (Ctrl+=)"
                    onClick={() => {
                      const next = Math.round(Math.min(1.75, (config.uiScale ?? 1.1) + 0.1) * 100) / 100;
                      setConfig({ ...config, uiScale: next });
                      window.gitpulse.setZoomFactor(next);
                    }}
                  >
                    <Icon name="plus" size={12} />
                  </button>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 5 }}>
                {[1, 1.1, 1.25, 1.4, 1.5, 1.75].map((preset) => {
                  const selected = Math.abs((config.uiScale ?? 1.1) - preset) < 0.01;
                  return (
                    <button
                      key={preset}
                      type="button"
                      className="btn"
                      onClick={() => {
                        setConfig({ ...config, uiScale: preset });
                        window.gitpulse.setZoomFactor(preset);
                      }}
                      style={{
                        justifyContent: 'center',
                        padding: '4px 6px',
                        fontSize: 11,
                        borderColor: selected ? 'var(--accent)' : undefined,
                        background: selected ? 'hsl(var(--primary) / 0.14)' : undefined,
                      }}
                    >
                      {Math.round(preset * 100)}%
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                Shortcuts: Ctrl/Cmd + = (larger), Ctrl/Cmd + - (smaller), Ctrl/Cmd + 0 (reset)
              </div>
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
              <input
                type="checkbox"
                checked={config.destroyOnClose}
                onChange={(e) => setConfig({ ...config, destroyOnClose: e.target.checked })}
              />
              Destroy window on close (keeps tray RAM ~30–50 MB)
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
              Poll interval (seconds):
              <input
                className="input"
                type="number"
                style={{ width: 80 }}
                min={15}
                value={config.pollIntervalSec}
                onChange={(e) => setConfig({ ...config, pollIntervalSec: Number(e.target.value) || 60 })}
              />
            </label>
          </div>

          <button
            className="btn btn-primary"
            style={{ justifyContent: 'center' }}
            onClick={async () => {
              await onSave(config);
              onClose();
            }}
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
};

export const NotificationsModal: React.FC<{
  notifications: NotificationEvent[];
  onMarkAllRead: () => void;
  onSelectMRKey: (mrKey: string) => void;
  onClose: () => void;
}> = ({ notifications, onMarkAllRead, onSelectMRKey, onClose }) => (
  <div className="modal-backdrop">
    <div className="modal">
      <div className="modal-header">
        <span>Notifications ({notifications.filter((n) => !n.read).length} unread)</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn" onClick={onMarkAllRead}>Mark all read</button>
          <span style={{ cursor: 'pointer', display: 'inline-flex' }} onClick={onClose}>
            <Icon name="x" size={16} />
          </span>
        </div>
      </div>
      <div className="modal-body">
        {notifications.length === 0 && (
          <div style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: 20 }}>
            No MR notifications yet. We'll alert you when MRs are reviewed or ready to merge.
          </div>
        )}
        {notifications.map((n) => (
          <div
            key={n.id}
            onClick={() => {
              onSelectMRKey(n.mrKey);
              onClose();
            }}
            style={{
              padding: 10,
              borderRadius: 6,
              background: n.read ? 'var(--bg-canvas)' : 'rgba(56, 189, 248, 0.1)',
              border: '1px solid var(--border)',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>{n.title}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{n.body}</div>
          </div>
        ))}
      </div>
    </div>
  </div>
);
