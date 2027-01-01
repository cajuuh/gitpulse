import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } from 'electron';
import { join } from 'node:path';
import {
  AccountMRPollCache,
  createProvider,
  NotificationEngine,
  type AccountConfig,
  type CreateMergeRequestInput,
  type MergeRequest,
  type NotificationEvent,
} from '@gitpulse/core';
import * as git from './git.js';
import { loadAccounts, loadConfig, saveAccounts, saveConfig, type AppConfig } from './store.js';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let pollTimer: NodeJS.Timeout | null = null;

// Suppress noisy Chromium Linux dbus/vsync stderr logs and use native Wayland on Fedora
app.setName('gitpulse');
app.commandLine.appendSwitch('log-level', '3');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=128');
if (process.platform === 'linux') {
  process.env.CHROME_DESKTOP = 'gitpulse.desktop';
  app.commandLine.appendSwitch('class', 'gitpulse');
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}

const notificationEngine = new NotificationEngine();
const mrPollCache = new AccountMRPollCache();
let cachedMergeRequests: MergeRequest[] = [];
let notificationHistory: NotificationEvent[] = [];
let activePoll: Promise<void> | null = null;
let rerunPollRequested = false;
const avatarCache = new Map<string, string | null>();
const MAX_AVATAR_CACHE_ENTRIES = 100;
const accountUserCache = new Map<string, { emails: string[]; names: string[]; avatarUrl: string } | null>();

function setCachedAvatar(key: string, value: string | null): void {
  if (avatarCache.size >= MAX_AVATAR_CACHE_ENTRIES && !avatarCache.has(key)) {
    const oldestKey = avatarCache.keys().next().value;
    if (oldestKey !== undefined) avatarCache.delete(oldestKey);
  }
  avatarCache.set(key, value);
}

async function getAccountProfile(acc: AccountConfig) {
  if (accountUserCache.has(acc.id)) return accountUserCache.get(acc.id) ?? null;
  const base = acc.baseUrl.replace(/\/+$/, '');
  try {
    if (acc.provider === 'gitlab') {
      const res = await fetch(`${base}/api/v4/user`, {
        headers: { 'PRIVATE-TOKEN': acc.token },
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const u = (await res.json()) as {
          username?: string;
          name?: string;
          email?: string;
          public_email?: string;
          commit_email?: string;
          avatar_url?: string;
        };
        if (u.avatar_url) {
          const profile = {
            emails: [u.email, u.public_email, u.commit_email]
              .filter((v): v is string => Boolean(v))
              .map((v) => v.trim().toLowerCase()),
            names: [u.name, u.username]
              .filter((v): v is string => Boolean(v))
              .map((v) => v.trim().toLowerCase()),
            avatarUrl: u.avatar_url,
          };
          accountUserCache.set(acc.id, profile);
          return profile;
        }
      }
    } else if (acc.provider === 'github') {
      const apiBase = base.includes('api.github.com') ? base : `${base}/api/v3`;
      const res = await fetch(`${apiBase}/user`, {
        headers: {
          Authorization: `Bearer ${acc.token}`,
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const u = (await res.json()) as {
          login?: string;
          name?: string;
          email?: string;
          avatar_url?: string;
        };
        if (u.avatar_url) {
          const profile = {
            emails: [u.email]
              .filter((v): v is string => Boolean(v))
              .map((v) => v.trim().toLowerCase()),
            names: [u.name, u.login]
              .filter((v): v is string => Boolean(v))
              .map((v) => v.trim().toLowerCase()),
            avatarUrl: u.avatar_url,
          };
          accountUserCache.set(acc.id, profile);
          return profile;
        }
      }
    }
  } catch {
    // Ignore network/timeout errors
  }
  accountUserCache.set(acc.id, null);
  return null;
}

async function resolveProviderAvatar(
  email: string,
  authorName: string,
  accounts: AccountConfig[],
): Promise<string | null> {
  const key = email.trim().toLowerCase();
  const nameKey = authorName.trim().toLowerCase();
  const cacheKey = `${key}|${nameKey}`;
  if (!key && !nameKey) return null;
  if (avatarCache.has(cacheKey)) return avatarCache.get(cacheKey) ?? null;

  const ghNoreply = key.match(/^(?:(\d+)\+)?([^@]+)@users\.noreply\.github\.com$/);
  if (ghNoreply) {
    const url = ghNoreply[1]
      ? `https://avatars.githubusercontent.com/u/${ghNoreply[1]}?s=48`
      : `https://avatars.githubusercontent.com/${ghNoreply[2]}?s=48`;
    setCachedAvatar(cacheKey, url);
    return url;
  }

  for (const acc of accounts) {
    const profile = await getAccountProfile(acc);
    if (
      profile &&
      ((key && profile.emails.includes(key)) || (nameKey && profile.names.includes(nameKey)))
    ) {
      setCachedAvatar(cacheKey, profile.avatarUrl);
      return profile.avatarUrl;
    }

    const base = acc.baseUrl.replace(/\/+$/, '');
    try {
      if (acc.provider === 'gitlab') {
        const searchTerm = key || nameKey;
        const usersRes = await fetch(
          `${base}/api/v4/users?search=${encodeURIComponent(searchTerm)}`,
          {
            headers: { 'PRIVATE-TOKEN': acc.token },
            signal: AbortSignal.timeout(2500),
          },
        );
        if (usersRes.ok) {
          const users = (await usersRes.json()) as Array<{ avatar_url?: string }>;
          const url = users[0]?.avatar_url;
          if (url && !url.includes('gravatar.com')) {
            setCachedAvatar(cacheKey, url);
            return url;
          }
        }
      } else if (acc.provider === 'github' && key) {
        const apiBase = base.includes('api.github.com') ? base : `${base}/api/v3`;
        const res = await fetch(
          `${apiBase}/search/users?q=${encodeURIComponent(key)}+in:email`,
          {
            headers: {
              Authorization: `Bearer ${acc.token}`,
              Accept: 'application/vnd.github+json',
            },
            signal: AbortSignal.timeout(2500),
          },
        );
        if (res.ok) {
          const data = (await res.json()) as { items?: Array<{ avatar_url?: string }> };
          const url = data.items?.[0]?.avatar_url;
          if (url) {
            setCachedAvatar(cacheKey, url);
            return url;
          }
        }
      }
    } catch {
      // Ignore network/timeout errors and fall through to next account or Gravatar
    }
  }

  setCachedAvatar(cacheKey, null);
  return null;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => openMainWindow());
}

function createTrayIcon() {
  const isMac = process.platform === 'darwin';
  if (!isMac) {
    // Linux libappindicator / StatusNotifierItem (and GNOME AppIndicator / Dash2Dock)
    // cannot decode SVG data URLs reliably and fall back to a 3-dot icon; use the PNG asset.
    const pngPath = join(app.getAppPath(), 'build/icon.png');
    const pngImg = nativeImage.createFromPath(pngPath);
    if (!pngImg.isEmpty()) {
      return pngImg.resize({ width: 22, height: 22, quality: 'best' });
    }
  }

  // Crisp Option 5 (Merged Fork AM Pulse) tray icon: template monochrome on macOS
  const upperColor = isMac ? '#000000' : '#d2a3f8';
  const lowerColor = isMac ? '#000000' : '#6cc5f5';
  const svg = isMac
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24">
        <path d="M2 7h2.5M6.5 7C9.5 7 9.5 12 11 12M2 17h2.5M6.5 17C9.5 17 9.5 12 11 12M13 12h1.5L16 6l1.5 12 1.5-8 1 2H22" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="5.5" cy="7" r="1.6" fill="none" stroke="#000000" stroke-width="1.8"/>
        <circle cx="5.5" cy="17" r="1.6" fill="none" stroke="#000000" stroke-width="1.8"/>
        <circle cx="12" cy="12" r="1.6" fill="#000000"/>
      </svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24">
        <rect x="1" y="1" width="22" height="22" rx="5" fill="#0f0f17" stroke="#28283d" stroke-width="1"/>
        <path d="M3 8h2M7 8C9.5 8 9.5 12 11 12" fill="none" stroke="${upperColor}" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M3 16h2M7 16C9.5 16 9.5 12 11 12" fill="none" stroke="${lowerColor}" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M13 12h1.2L15.8 6.5l1.6 11 1.4-7 1 1.5H21" fill="none" stroke="${lowerColor}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="6" cy="8" r="1.3" fill="#0f0f17" stroke="${upperColor}" stroke-width="1.4"/>
        <circle cx="6" cy="16" r="1.3" fill="#0f0f17" stroke="${lowerColor}" stroke-width="1.4"/>
        <circle cx="12" cy="12" r="1.4" fill="${lowerColor}"/>
      </svg>`;
  const img = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
  if (isMac) img.setTemplateImage(true);
  return img;
}

function updateTrayMenu(): void {
  if (!tray) return;
  const readyCount = cachedMergeRequests.filter((m) => m.readyToMerge).length;
  const unreadCount = notificationHistory.filter((n) => !n.read).length;

  tray.setToolTip(`gitpulse — ${readyCount} ready to merge | ${unreadCount} unread`);
  const menu = Menu.buildFromTemplate([
    { label: 'Open gitpulse', click: () => openMainWindow() },
    { label: `Ready to Merge (${readyCount})`, enabled: false },
    { label: `Unread Alerts (${unreadCount})`, enabled: false },
    { type: 'separator' },
    { label: 'Check MRs Now', click: () => void pollAllAccounts() },
    {
      label: 'Quit gitpulse',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function openMainWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 640,
    minHeight: 480,
    backgroundColor: '#0f0f17',
    icon: join(app.getAppPath(), 'build/icon.png'),
    title: 'gitpulse',
    webPreferences: {
      preload: join(app.getAppPath(), 'dist-electron/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(join(app.getAppPath(), 'dist/index.html'));
  }

  // Destroy-on-close keeps idle RAM ~30-50MB while tray daemon keeps polling
  mainWindow.on('close', (event) => {
    const cfg = loadConfig();
    if (!isQuitting && cfg.destroyOnClose) {
      event.preventDefault();
      mainWindow?.destroy();
      mainWindow = null;
    }
  });
}

async function executePollAllAccounts(): Promise<void> {
  const accounts = loadAccounts();
  mrPollCache.pruneAccounts(accounts.map((a) => a.id));

  if (!accounts.length) {
    cachedMergeRequests = [];
    updateTrayMenu();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('gitpulse:mrs-updated', {
        mergeRequests: cachedMergeRequests,
        notifications: notificationHistory,
      });
    }
    return;
  }

  for (const account of accounts) {
    try {
      const provider = createProvider(account);
      const [createdRes, reviewReqRes, mergedRes] = await Promise.allSettled([
        provider.listMergeRequests({ scope: 'created_by_me', state: 'opened' }),
        provider.listMergeRequests({ scope: 'assigned_to_me', state: 'opened' }),
        provider.listMergeRequests({ scope: 'created_by_me', state: 'merged' }),
      ]);

      if (createdRes.status === 'rejected') {
        console.error(`[gitpulse] Poll error (${account.name} created_by_me):`, createdRes.reason);
      }
      if (reviewReqRes.status === 'rejected') {
        console.error(`[gitpulse] Poll error (${account.name} assigned_to_me):`, reviewReqRes.reason);
      }
      if (mergedRes.status === 'rejected') {
        console.error(`[gitpulse] Poll error (${account.name} merged):`, mergedRes.reason);
      }

      const { opened } = mrPollCache.applyPollResult(account.id, {
        created: createdRes.status === 'fulfilled' ? createdRes.value : undefined,
        assigned: reviewReqRes.status === 'fulfilled' ? reviewReqRes.value : undefined,
        merged: mergedRes.status === 'fulfilled' ? mergedRes.value : undefined,
      });

      // Only diff notifications when at least one opened-MR query succeeded
      if (createdRes.status === 'fulfilled' || reviewReqRes.status === 'fulfilled') {
        const events = notificationEngine.diff(opened, {
          currentUsername: account.username,
        });
        for (const ev of events) {
          notificationHistory.unshift(ev);
          if (Notification.isSupported()) {
            const notif = new Notification({ title: ev.title, body: ev.body });
            notif.on('click', () => openMainWindow());
            notif.show();
          }
        }
      }
    } catch (err) {
      console.error(`[gitpulse] Poll error for ${account.name}:`, err);
    }
  }

  cachedMergeRequests = mrPollCache.getAllMergeRequests();
  notificationHistory = notificationHistory.slice(0, 100);
  updateTrayMenu();

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('gitpulse:mrs-updated', {
      mergeRequests: cachedMergeRequests,
      notifications: notificationHistory,
    });
  }
}

async function pollAllAccounts(): Promise<void> {
  if (activePoll) {
    rerunPollRequested = true;
    return activePoll;
  }

  const run = (async () => {
    do {
      rerunPollRequested = false;
      await executePollAllAccounts();
    } while (rerunPollRequested);
  })();

  activePoll = run;
  try {
    await run;
  } finally {
    if (activePoll === run) activePoll = null;
  }
}

function restartPoller(): void {
  if (pollTimer) clearInterval(pollTimer);
  const cfg = loadConfig();
  const intervalMs = Math.max(15, cfg.pollIntervalSec) * 1000;
  pollTimer = setInterval(() => void pollAllAccounts(), intervalMs);
}

function registerIpc(): void {
  ipcMain.handle('config:get', () => loadConfig());
  ipcMain.handle('config:set', (_e, cfg: AppConfig) => {
    saveConfig(cfg);
    restartPoller();
    return cfg;
  });

  ipcMain.handle('accounts:list', () => loadAccounts());
  ipcMain.handle('accounts:save', async (_e, accounts: AccountConfig[]) => {
    // Resolve usernames for any new accounts
    const enriched = await Promise.all(
      accounts.map(async (acc) => {
        if (acc.username) return acc;
        try {
          const user = await createProvider(acc).getCurrentUser();
          return { ...acc, username: user.username };
        } catch {
          return acc;
        }
      }),
    );
    avatarCache.clear();
    accountUserCache.clear();
    saveAccounts(enriched);
    void pollAllAccounts();
    return enriched;
  });

  ipcMain.handle('repo:pick', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('repo:snapshot', async (_e, repoPath: string) => {
    const snap = await git.getRepoSnapshot(repoPath);
    const accounts = loadAccounts();
    const uniqueAuthors = new Map<string, { email: string; name: string }>();
    for (const r of snap.graphRows) {
      const email = r.commit.authorEmail.trim().toLowerCase();
      const name = r.commit.authorName.trim();
      const k = `${email}|${name.toLowerCase()}`;
      if ((email || name) && !uniqueAuthors.has(k)) {
        uniqueAuthors.set(k, { email, name });
      }
    }
    const resolved = new Map<string, string>();
    await Promise.all(
      Array.from(uniqueAuthors.entries()).map(async ([k, author]) => {
        const url = await resolveProviderAvatar(author.email, author.name, accounts);
        if (url) resolved.set(k, url);
      }),
    );
    if (resolved.size > 0) {
      for (const row of snap.graphRows) {
        const k = `${row.commit.authorEmail.trim().toLowerCase()}|${row.commit.authorName.trim().toLowerCase()}`;
        const url = resolved.get(k);
        if (url) row.commit.authorAvatarUrl = url;
      }
    }
    return snap;
  });
  ipcMain.handle('repo:diff', (_e, repoPath: string, filePath: string, staged: boolean) =>
    git.getFileDiff(repoPath, filePath, staged),
  );
  ipcMain.handle('repo:stage', (_e, repoPath: string, filePath: string) => git.stageFile(repoPath, filePath));
  ipcMain.handle('repo:unstage', (_e, repoPath: string, filePath: string) => git.unstageFile(repoPath, filePath));
  ipcMain.handle('repo:stageAll', (_e, repoPath: string) => git.stageAll(repoPath));
  ipcMain.handle('repo:commit', (_e, repoPath: string, message: string) => git.commitChanges(repoPath, message));
  ipcMain.handle('repo:checkout', (_e, repoPath: string, branch: string) => git.checkoutBranch(repoPath, branch));
  ipcMain.handle('repo:createBranch', (_e, repoPath: string, branch: string) => git.createBranch(repoPath, branch));
  ipcMain.handle('repo:pull', (_e, repoPath: string) => git.pullRepo(repoPath));
  ipcMain.handle('repo:push', (_e, repoPath: string, branch?: string) => git.pushRepo(repoPath, branch));
  ipcMain.handle('repo:stashSave', (_e, repoPath: string, msg?: string) => git.stashSave(repoPath, msg));
  ipcMain.handle('repo:stashPop', (_e, repoPath: string) => git.stashPop(repoPath));

  ipcMain.handle('mr:listCached', () => ({
    mergeRequests: cachedMergeRequests,
    notifications: notificationHistory,
  }));
  ipcMain.handle('mr:pollNow', async () => {
    await pollAllAccounts();
    return { mergeRequests: cachedMergeRequests, notifications: notificationHistory };
  });
  ipcMain.handle('mr:create', async (_e, accountId: string, input: CreateMergeRequestInput) => {
    const acc = loadAccounts().find((a) => a.id === accountId);
    if (!acc) throw new Error('Account not found');
    const mr = await createProvider(acc).createMergeRequest(input);
    void pollAllAccounts();
    return mr;
  });
  ipcMain.handle(
    'mr:setDraft',
    async (_e, accountId: string, projectId: string, iid: number, draft: boolean) => {
      const acc = loadAccounts().find((a) => a.id === accountId);
      if (!acc) throw new Error('Account not found');
      const mr = await createProvider(acc).setDraft(projectId, iid, draft);
      void pollAllAccounts();
      return mr;
    },
  );
  ipcMain.handle(
    'mr:updateReviewers',
    async (_e, accountId: string, projectId: string, iid: number, reviewerIds: string[]) => {
      const acc = loadAccounts().find((a) => a.id === accountId);
      if (!acc) throw new Error('Account not found');
      const mr = await createProvider(acc).updateReviewers(projectId, iid, reviewerIds);
      void pollAllAccounts();
      return mr;
    },
  );
  ipcMain.handle('mr:members', async (_e, accountId: string, projectId: string, query?: string) => {
    const acc = loadAccounts().find((a) => a.id === accountId);
    if (!acc) throw new Error('Account not found');
    return createProvider(acc).listProjectMembers(projectId, query);
  });
  ipcMain.handle('mr:approve', async (_e, accountId: string, projectId: string, iid: number) => {
    const acc = loadAccounts().find((a) => a.id === accountId);
    if (!acc) throw new Error('Account not found');
    await createProvider(acc).approveMergeRequest(projectId, iid);
    void pollAllAccounts();
  });
  ipcMain.handle('mr:merge', async (_e, accountId: string, projectId: string, iid: number) => {
    const acc = loadAccounts().find((a) => a.id === accountId);
    if (!acc) throw new Error('Account not found');
    await createProvider(acc).mergeMergeRequest(projectId, iid);
    void pollAllAccounts();
  });
  ipcMain.handle('mr:comments', async (_e, accountId: string, projectId: string, iid: number) => {
    const acc = loadAccounts().find((a) => a.id === accountId);
    if (!acc) throw new Error('Account not found');
    return createProvider(acc).listComments(projectId, iid);
  });
  ipcMain.handle('mr:addComment', async (_e, accountId: string, projectId: string, iid: number, body: string) => {
    const acc = loadAccounts().find((a) => a.id === accountId);
    if (!acc) throw new Error('Account not found');
    return createProvider(acc).addComment(projectId, iid, body);
  });
  ipcMain.handle(
    'mr:resolveThread',
    async (
      _e,
      accountId: string,
      projectId: string,
      iid: number,
      threadId: string,
      resolved: boolean,
    ) => {
      const acc = loadAccounts().find((a) => a.id === accountId);
      if (!acc) throw new Error('Account not found');
      await createProvider(acc).resolveThread(projectId, iid, threadId, resolved);
      void pollAllAccounts();
    },
  );
  ipcMain.handle('notifications:markAllRead', () => {
    notificationHistory = notificationHistory.map((n) => ({ ...n, read: true }));
    updateTrayMenu();
    return notificationHistory;
  });
  ipcMain.handle(
    'pipelines:overview',
    async (_e, accountId: string, projectId: string, limit?: number) => {
      const acc = loadAccounts().find((a) => a.id === accountId);
      if (!acc) throw new Error('Account not found');
      return createProvider(acc).getPipelinesOverview(projectId, limit);
    },
  );
  ipcMain.handle(
    'pipelines:jobs',
    async (_e, accountId: string, projectId: string, pipelineId: string) => {
      const acc = loadAccounts().find((a) => a.id === accountId);
      if (!acc) throw new Error('Account not found');
      return createProvider(acc).getPipelineJobs(projectId, pipelineId);
    },
  );
  ipcMain.handle(
    'pipelines:retry',
    async (_e, accountId: string, projectId: string, pipelineId: string) => {
      const acc = loadAccounts().find((a) => a.id === accountId);
      if (!acc) throw new Error('Account not found');
      return createProvider(acc).retryPipeline(projectId, pipelineId);
    },
  );
  ipcMain.handle('shell:openExternal', (_e, url: string) => shell.openExternal(url));
  ipcMain.handle('clipboard:writeText', (_e, text: string) => clipboard.writeText(text));
}

app.whenReady().then(() => {
  tray = new Tray(createTrayIcon());
  tray.on('click', () => openMainWindow());
  updateTrayMenu();
  registerIpc();
  openMainWindow();
  restartPoller();
  void pollAllAccounts();
});

app.on('before-quit', () => {
  isQuitting = true;
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    isQuitting = true;
    app.quit();
  });
}

app.on('window-all-closed', () => {
  // Intentionally keep tray daemon alive
});
