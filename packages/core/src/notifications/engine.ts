import type { MergeRequest, NotificationEvent, NotificationType } from '../types/index.js';

export interface NotificationDiffOptions {
  currentUsername?: string;
}

/**
 * Pure state-transition diff engine for Merge/Pull Requests.
 * Compares previous MR snapshots against the latest poll and emits notifications
 * only when meaningful transitions occur.
 */
export class NotificationEngine {
  private snapshots = new Map<string, MergeRequest>();
  private initialized = false;

  seed(mrs: MergeRequest[]): void {
    this.snapshots.clear();
    for (const mr of mrs) {
      this.snapshots.set(mr.key, mr);
    }
    this.initialized = true;
  }

  diff(latest: MergeRequest[], options: NotificationDiffOptions = {}): NotificationEvent[] {
    if (!this.initialized) {
      this.seed(latest);
      return [];
    }

    const events: NotificationEvent[] = [];
    const now = new Date().toISOString();

    for (const mr of latest) {
      const prev = this.snapshots.get(mr.key);

      if (!prev) {
        // Newly discovered MR where current user was requested as reviewer
        const isRequested =
          options.currentUsername &&
          mr.reviewers.some((r) => r.user.username === options.currentUsername);
        if (isRequested) {
          events.push(
            this.makeEvent(
              'REVIEW_REQUESTED',
              `Review requested: !${mr.iid} ${mr.title}`,
              `${mr.author.name} requested your review in ${mr.projectName}`,
              mr,
              now,
            ),
          );
        }
        this.snapshots.set(mr.key, mr);
        continue;
      }

      // 1. Ready to merge transition (highest signal)
      if (!prev.readyToMerge && mr.readyToMerge) {
        events.push(
          this.makeEvent(
            'MR_READY_TO_MERGE',
            `Ready to merge: !${mr.iid} ${mr.title}`,
            `${mr.projectName} (${mr.sourceBranch} → ${mr.targetBranch}) has all approvals & green checks.`,
            mr,
            now,
          ),
        );
      }

      // 2. New approval
      if (mr.approvalsCount > prev.approvalsCount) {
        const newApprovers = mr.reviewers
          .filter(
            (r) =>
              r.decision === 'approved' &&
              !prev.reviewers.some((pr) => pr.user.id === r.user.id && pr.decision === 'approved'),
          )
          .map((r) => r.user.name);
        const who = newApprovers.length ? newApprovers.join(', ') : 'A reviewer';
        events.push(
          this.makeEvent(
            'MR_APPROVED',
            `Approved: !${mr.iid} ${mr.title}`,
            `${who} approved (${mr.approvalsCount}/${Math.max(1, mr.approvalsRequired)}).`,
            mr,
            now,
          ),
        );
      }

      // 3. Changes requested
      const prevChanges = prev.reviewers.filter((r) => r.decision === 'changes_requested').length;
      const nextChanges = mr.reviewers.filter((r) => r.decision === 'changes_requested').length;
      if (nextChanges > prevChanges) {
        events.push(
          this.makeEvent(
            'MR_CHANGES_REQUESTED',
            `Changes requested: !${mr.iid} ${mr.title}`,
            `A reviewer requested changes in ${mr.projectName}.`,
            mr,
            now,
          ),
        );
      }

      // 4. New comments
      if (mr.commentCount > prev.commentCount) {
        const delta = mr.commentCount - prev.commentCount;
        events.push(
          this.makeEvent(
            'MR_COMMENTED',
            `New comment${delta > 1 ? 's' : ''}: !${mr.iid} ${mr.title}`,
            `${delta} new comment${delta > 1 ? 's' : ''} in ${mr.projectName}.`,
            mr,
            now,
          ),
        );
      }

      // 5. Pipeline status transitions
      if (prev.pipelineStatus !== 'failed' && mr.pipelineStatus === 'failed') {
        events.push(
          this.makeEvent(
            'MR_PIPELINE_FAILED',
            `Pipeline failed: !${mr.iid} ${mr.title}`,
            `CI checks failed in ${mr.projectName}.`,
            mr,
            now,
          ),
        );
      } else if (prev.pipelineStatus === 'running' && mr.pipelineStatus === 'success') {
        events.push(
          this.makeEvent(
            'MR_PIPELINE_PASSED',
            `Pipeline passed: !${mr.iid} ${mr.title}`,
            `CI checks passed in ${mr.projectName}.`,
            mr,
            now,
          ),
        );
      }

      // 6. Newly tagged as reviewer
      if (options.currentUsername) {
        const wasReviewer = prev.reviewers.some((r) => r.user.username === options.currentUsername);
        const isReviewer = mr.reviewers.some((r) => r.user.username === options.currentUsername);
        if (!wasReviewer && isReviewer) {
          events.push(
            this.makeEvent(
              'REVIEW_REQUESTED',
              `Review requested: !${mr.iid} ${mr.title}`,
              `You were tagged as a reviewer in ${mr.projectName}.`,
              mr,
              now,
            ),
          );
        }
      }

      this.snapshots.set(mr.key, mr);
    }

    return events;
  }

  private makeEvent(
    type: NotificationType,
    title: string,
    body: string,
    mr: MergeRequest,
    timestamp: string,
  ): NotificationEvent {
    return {
      id: `${type}:${mr.key}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
      type,
      title,
      body,
      mrKey: mr.key,
      webUrl: mr.webUrl,
      projectName: mr.projectName,
      iid: mr.iid,
      timestamp,
      read: false,
    };
  }
}
