import * as BackgroundFetch from 'expo-background-fetch';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { createProvider, NotificationEngine, type MergeRequest, type NotificationEvent } from '@gitpulse/core';
import { loadMobileAccounts } from './storage';

const BACKGROUND_POLL_TASK = 'GITPULSE_MR_POLL';
const engine = new NotificationEngine();

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function requestNotificationPermissions(): Promise<boolean> {
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

export async function pollMobileMRs(): Promise<{
  mergeRequests: MergeRequest[];
  events: NotificationEvent[];
}> {
  const accounts = await loadMobileAccounts();
  const allMRs: MergeRequest[] = [];
  const allEvents: NotificationEvent[] = [];

  for (const acc of accounts) {
    try {
      const provider = createProvider(acc);
      const [created, assigned] = await Promise.all([
        provider.listMergeRequests({ scope: 'created_by_me', state: 'opened' }),
        provider.listMergeRequests({ scope: 'assigned_to_me', state: 'opened' }),
      ]);
      const map = new Map<string, MergeRequest>();
      for (const mr of [...created, ...assigned]) map.set(mr.key, mr);
      const list = Array.from(map.values());
      allMRs.push(...list);

      const events = engine.diff(list, { currentUsername: acc.username });
      for (const ev of events) {
        allEvents.push(ev);
        await Notifications.scheduleNotificationAsync({
          content: { title: ev.title, body: ev.body, data: { mrKey: ev.mrKey } },
          trigger: null,
        });
      }
    } catch {
      // Ignore transient network errors on mobile
    }
  }

  return { mergeRequests: allMRs, events: allEvents };
}

TaskManager.defineTask(BACKGROUND_POLL_TASK, async () => {
  const { events } = await pollMobileMRs();
  return events.length > 0
    ? BackgroundFetch.BackgroundFetchResult.NewData
    : BackgroundFetch.BackgroundFetchResult.NoData;
});

export async function registerBackgroundPoll(): Promise<void> {
  const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_POLL_TASK);
  if (!isRegistered) {
    await BackgroundFetch.registerTaskAsync(BACKGROUND_POLL_TASK, {
      minimumInterval: 60 * 5,
      stopOnTerminate: false,
      startOnBoot: true,
    });
  }
}
