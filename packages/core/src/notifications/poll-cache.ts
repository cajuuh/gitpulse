import type { MergeRequest } from '../types/index.js';

export interface AccountMRScopesUpdate {
  /** Freshly fetched opened MRs created by the user, or undefined if the request failed. */
  created?: MergeRequest[];
  /** Freshly fetched opened MRs assigned/review-requested for the user, or undefined if the request failed. */
  assigned?: MergeRequest[];
  /** Freshly fetched recently merged MRs, or undefined if the request failed. */
  merged?: MergeRequest[];
}

interface AccountMRScopes {
  created: MergeRequest[];
  assigned: MergeRequest[];
  merged: MergeRequest[];
}

/**
 * Retains last-known-good Merge Requests per account and per query scope so transient
 * network, timeout, or rate-limit errors never wipe the sidebar MR list to 0.
 */
export class AccountMRPollCache {
  private readonly byAccount = new Map<string, AccountMRScopes>();

  pruneAccounts(activeAccountIds: Iterable<string>): void {
    const active = new Set(activeAccountIds);
    for (const id of this.byAccount.keys()) {
      if (!active.has(id)) {
        this.byAccount.delete(id);
      }
    }
  }

  applyPollResult(
    accountId: string,
    update: AccountMRScopesUpdate,
  ): { opened: MergeRequest[]; all: MergeRequest[] } {
    const prev = this.byAccount.get(accountId) ?? {
      created: [],
      assigned: [],
      merged: [],
    };
    const next: AccountMRScopes = {
      created: update.created ?? prev.created,
      assigned: update.assigned ?? prev.assigned,
      merged: update.merged ?? prev.merged,
    };
    this.byAccount.set(accountId, next);
    return this.buildAccountView(next);
  }

  getAllMergeRequests(): MergeRequest[] {
    const all: MergeRequest[] = [];
    for (const scopes of this.byAccount.values()) {
      all.push(...this.buildAccountView(scopes).all);
    }
    return all;
  }

  private buildAccountView(scopes: AccountMRScopes): { opened: MergeRequest[]; all: MergeRequest[] } {
    const openedMap = new Map<string, MergeRequest>();
    for (const mr of [...scopes.created, ...scopes.assigned]) {
      openedMap.set(mr.key, mr);
    }
    const allMap = new Map<string, MergeRequest>(openedMap);
    for (const mr of scopes.merged) {
      if (!allMap.has(mr.key)) {
        allMap.set(mr.key, mr);
      }
    }
    return {
      opened: Array.from(openedMap.values()),
      all: Array.from(allMap.values()),
    };
  }
}
