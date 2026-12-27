import type { AccountConfig } from '../types/index.js';
import { GitHubProvider } from './github.js';
import { GitLabProvider } from './gitlab.js';
import type { GitProvider } from './types.js';

export function createProvider(account: AccountConfig): GitProvider {
  return account.provider === 'gitlab' ? new GitLabProvider(account) : new GitHubProvider(account);
}
