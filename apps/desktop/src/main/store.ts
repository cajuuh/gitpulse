import { app, safeStorage } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AccountConfig, ThemeId, ThemeMode } from '@gitpulse/core';

export interface AppConfig {
  repos: string[];
  activeRepo?: string;
  pollIntervalSec: number;
  destroyOnClose: boolean;
  themeMode?: ThemeMode;
  darkTheme?: ThemeId;
  lightTheme?: ThemeId;
  uiScale?: number;
}

const DEFAULT_CONFIG: AppConfig = {
  repos: [],
  pollIntervalSec: 60,
  destroyOnClose: true,
  themeMode: 'system',
  darkTheme: 'dark-magic',
  lightTheme: 'dark-magic-light',
  uiScale: 1.1,
};

let migratedLegacyData = false;

function getDataDir(): string {
  const dir = app.getPath('userData');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  if (!migratedLegacyData) {
    migratedLegacyData = true;
    // Before app.setName('gitpulse'), userData lived under <config>/@gitpulse/desktop
    const legacyDir = join(dirname(dir), '@gitpulse', 'desktop');
    if (legacyDir !== dir && existsSync(legacyDir)) {
      for (const name of ['config.json', 'accounts.enc']) {
        const src = join(legacyDir, name);
        const dst = join(dir, name);
        if (existsSync(src) && !existsSync(dst)) {
          try {
            copyFileSync(src, dst);
          } catch {
            // Ignore migration copy errors
          }
        }
      }
    }
  }
  return dir;
}

export function loadConfig(): AppConfig {
  const file = join(getDataDir(), 'config.json');
  if (!existsSync(file)) return { ...DEFAULT_CONFIG };
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(file, 'utf8')) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config: AppConfig): void {
  const file = join(getDataDir(), 'config.json');
  writeFileSync(file, JSON.stringify(config, null, 2), 'utf8');
}

export function loadAccounts(): AccountConfig[] {
  const file = join(getDataDir(), 'accounts.enc');
  if (!existsSync(file)) return [];
  try {
    const raw = readFileSync(file);
    const json = safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(raw)
      : raw.toString('utf8');
    return JSON.parse(json) as AccountConfig[];
  } catch {
    return [];
  }
}

export function saveAccounts(accounts: AccountConfig[]): void {
  const file = join(getDataDir(), 'accounts.enc');
  const json = JSON.stringify(accounts);
  if (safeStorage.isEncryptionAvailable()) {
    writeFileSync(file, safeStorage.encryptString(json));
  } else {
    writeFileSync(file, json, 'utf8');
  }
}
