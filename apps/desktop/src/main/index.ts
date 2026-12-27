import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } from 'electron';
import { join } from 'node:path';
import {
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
app.commandLine.appendSwitch('log-level', '3');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('disable-gpu-vsync');
}

const notificationEngine = new NotificationEngine();
let cachedMergeRequests: MergeRequest[] = [];
let notificationHistory: NotificationEvent[] = [];

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => openMainWindow());
}

function createTrayIcon() {
  // 16x16 crisp SVG data URL for system tray
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
    <circle cx="8" cy="8" r="7" fill="#1b1f27" stroke="#38bdf8" stroke-width="1.5"/>
    <path d="M4.5 9L7 6.5L9 9.5L11.5 5" fill="none" stroke="#4ade80" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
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
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#1b1f27',
    title: 'gitpulse',
    webPreferences: {
      preload: join(app.getAppPath(), 'dist-electron/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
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

async function pollAllAccounts(): Promise<void> {
  const accounts = loadAccounts();
  if (!accounts.length) return;

  const allMRs: MergeRequest[] = [];
  for (const account of accounts) {
    try {
      const provider = createProvider(account);
      const [created, reviewReq] = await Promise.all([
        provider.listMergeRequests({ scope: 'created_by_me', state: 'opened' }),
        provider.listMergeRequests({ scope: 'assigned_to_me', state: 'opened' }),
      ]);
      const mergedMap = new Map<string, MergeRequest>();
      for (const mr of [...created, ...reviewReq]) mergedMap.set(mr.key, mr);
      allMRs.push(...mergedMap.values());

      const events = notificationEngine.diff(Array.from(mergedMap.values()), {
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
    } catch (err) {
      console.error(`[gitpulse] Poll error for ${account.name}:`, err);
    }
  }

  cachedMergeRequests = allMRs;
  notificationHistory = notificationHistory.slice(0, 100);
  updateTrayMenu();

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('gitpulse:mrs-updated', {
      mergeRequests: cachedMergeRequests,
      notifications: notificationHistory,
    });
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
    saveAccounts(enriched);
    void pollAllAccounts();
    return enriched;
  });

  ipcMain.handle('repo:pick', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('repo:snapshot', (_e, repoPath: string) => git.getRepoSnapshot(repoPath));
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
  ipcMain.handle('notifications:markAllRead', () => {
    notificationHistory = notificationHistory.map((n) => ({ ...n, read: true }));
    updateTrayMenu();
    return notificationHistory;
  });
  ipcMain.handle('shell:openExternal', (_e, url: string) => shell.openExternal(url));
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

app.on('window-all-closed', () => {
  // Intentionally keep tray daemon alive
});
