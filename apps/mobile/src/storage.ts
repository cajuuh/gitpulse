import * as SecureStore from 'expo-secure-store';
import type { AccountConfig } from '@gitpulse/core';

const ACCOUNTS_KEY = 'gitpulse_accounts_v1';

export async function loadMobileAccounts(): Promise<AccountConfig[]> {
  try {
    const raw = await SecureStore.getItemAsync(ACCOUNTS_KEY);
    return raw ? (JSON.parse(raw) as AccountConfig[]) : [];
  } catch {
    return [];
  }
}

export async function saveMobileAccounts(accounts: AccountConfig[]): Promise<void> {
  await SecureStore.setItemAsync(ACCOUNTS_KEY, JSON.stringify(accounts));
}
