import React, { useEffect, useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import {
  parseRemoteUrl,
  type AccountConfig,
  type MergeRequest,
  type NotificationEvent,
  type ProviderType,
  type ProviderUser,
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
          <X size={16} style={{ cursor: 'pointer' }} onClick={onClose} />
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
                    {selected && <Check size={13} color="var(--green)" />}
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

export const SettingsModal: React.FC<{
  accounts: AccountConfig[];
  config: AppConfig;
  onSave: (accounts: AccountConfig[], config: AppConfig) => Promise<void>;
  onClose: () => void;
}> = ({ accounts: initialAccounts, config: initialConfig, onSave, onClose }) => {
  const [accounts, setAccounts] = useState<AccountConfig[]>(initialAccounts);
  const [config, setConfig] = useState<AppConfig>(initialConfig);
  const [provider, setProvider] = useState<ProviderType>('gitlab');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://gitlab.com');
  const [token, setToken] = useState('');

  const addAccount = () => {
    if (!name.trim() || !token.trim()) return;
    setAccounts((prev) => [
      ...prev,
      {
        id: `${provider}-${Date.now()}`,
        name: name.trim(),
        provider,
        baseUrl: baseUrl.trim(),
        token: token.trim(),
      },
    ]);
    setName('');
    setToken('');
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <span>Accounts & Lightweight Settings</span>
          <X size={16} style={{ cursor: 'pointer' }} onClick={onClose} />
        </div>
        <div className="modal-body">
          <div style={{ fontWeight: 600, fontSize: 12 }}>Connected Accounts (Encrypted in OS Keychain)</div>
          {accounts.map((a) => (
            <div
              key={a.id}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 8, background: 'var(--bg-canvas)', borderRadius: 6 }}
            >
              <div>
                <div style={{ fontWeight: 600 }}>{a.name} ({a.provider})</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{a.baseUrl} {a.username ? `• @${a.username}` : ''}</div>
              </div>
              <Trash2
                size={14}
                style={{ cursor: 'pointer', color: 'var(--red)' }}
                onClick={() => setAccounts((prev) => prev.filter((x) => x.id !== a.id))}
              />
            </div>
          ))}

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
            <button className="btn" onClick={addAccount}><Plus size={13} /> Add</button>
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
              await onSave(accounts, config);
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
          <X size={16} style={{ cursor: 'pointer' }} onClick={onClose} />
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
