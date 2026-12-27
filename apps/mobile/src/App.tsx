import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useColorScheme,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  createProvider,
  getTheme,
  resolveThemeId,
  type AccountConfig,
  type MergeRequest,
  type MergeRequestDiffFile,
  type NotificationEvent,
  type ProviderType,
  type ProviderUser,
  type ThemeMode,
  type ThemeTokens,
} from '@gitpulse/core';
import { loadMobileAccounts, saveMobileAccounts } from './storage';
import {
  pollMobileMRs,
  registerBackgroundPoll,
  requestNotificationPermissions,
} from './notifications';

type Tab = 'mrs' | 'inbox' | 'accounts';

export default function App() {
  const systemScheme = useColorScheme();
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const theme = useMemo(
    () =>
      getTheme(
        resolveThemeId({
          mode: themeMode,
          systemIsDark: systemScheme !== 'light',
        }),
      ),
    [themeMode, systemScheme],
  );
  const styles = useMemo(() => makeStyles(theme.tokens.colors), [theme]);

  const [tab, setTab] = useState<Tab>('mrs');
  const [accounts, setAccounts] = useState<AccountConfig[]>([]);
  const [mergeRequests, setMergeRequests] = useState<MergeRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'ready'>('all');

  // Selected MR detail
  const [selectedMR, setSelectedMR] = useState<MergeRequest | null>(null);
  const [diffs, setDiffs] = useState<MergeRequestDiffFile[]>([]);
  const [members, setMembers] = useState<ProviderUser[]>([]);

  // New account form
  const [provider, setProvider] = useState<ProviderType>('gitlab');
  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://gitlab.com');
  const [token, setToken] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await pollMobileMRs();
      setMergeRequests(res.mergeRequests);
      if (res.events.length) {
        setNotifications((prev) => [...res.events, ...prev].slice(0, 100));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await requestNotificationPermissions();
      await registerBackgroundPoll().catch(() => {});
      const accs = await loadMobileAccounts();
      setAccounts(accs);
      if (accs.length) await refresh();
    })();
  }, [refresh]);

  const openMRDetail = async (mr: MergeRequest) => {
    setSelectedMR(mr);
    setDiffs([]);
    setMembers([]);
    const acc = accounts.find((a) => a.id === mr.accountId);
    if (!acc) return;
    const p = createProvider(acc);
    const [d, m] = await Promise.all([
      p.getMergeRequestDiffs(mr.projectId, mr.iid).catch(() => []),
      p.listProjectMembers(mr.projectId).catch(() => []),
    ]);
    setDiffs(d);
    setMembers(m);
  };

  const handleTagReviewer = async (user: ProviderUser) => {
    if (!selectedMR) return;
    const acc = accounts.find((a) => a.id === selectedMR.accountId);
    if (!acc) return;
    const current = selectedMR.reviewers.map((r) => r.user.id);
    const next = current.includes(user.id)
      ? current.filter((id) => id !== user.id)
      : [...current, user.id];
    const updated = await createProvider(acc).updateReviewers(
      selectedMR.projectId,
      selectedMR.iid,
      next,
    );
    setSelectedMR(updated);
    setMergeRequests((prev) => prev.map((m) => (m.key === updated.key ? updated : m)));
  };

  const handleAddAccount = async () => {
    if (!label.trim() || !token.trim()) return;
    const next: AccountConfig[] = [
      ...accounts,
      {
        id: `${provider}-${Date.now()}`,
        name: label.trim(),
        provider,
        baseUrl: baseUrl.trim(),
        token: token.trim(),
      },
    ];
    await saveMobileAccounts(next);
    setAccounts(next);
    setLabel('');
    setToken('');
    await refresh();
  };

  const visibleMRs =
    filter === 'ready' ? mergeRequests.filter((m) => m.readyToMerge) : mergeRequests;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style={theme.base === 'dark' ? 'light' : 'dark'} />
      <View style={styles.header}>
        <Text style={styles.logo}>⚡ gitpulse</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            style={styles.refreshBtn}
            onPress={() => setThemeMode(theme.base === 'dark' ? 'light' : 'dark')}
          >
            <Text style={styles.btnText}>{theme.base === 'dark' ? '☀ Light' : '☾ Dark'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.refreshBtn} onPress={() => void refresh()}>
            {loading ? (
              <ActivityIndicator color={theme.tokens.colors.primary} size="small" />
            ) : (
              <Text style={styles.btnText}>Sync</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {tab === 'mrs' && (
        <View style={styles.body}>
          <View style={styles.filterRow}>
            <TouchableOpacity
              style={[styles.pill, filter === 'all' && styles.pillActive]}
              onPress={() => setFilter('all')}
            >
              <Text style={styles.pillText}>All ({mergeRequests.length})</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.pill, filter === 'ready' && styles.pillActive]}
              onPress={() => setFilter('ready')}
            >
              <Text style={styles.pillText}>
                Ready to Merge ({mergeRequests.filter((m) => m.readyToMerge).length})
              </Text>
            </TouchableOpacity>
          </View>

          <FlatList
            data={visibleMRs}
            keyExtractor={(item) => item.key}
            ListEmptyComponent={
              <Text style={styles.empty}>No open MRs. Add a GitLab/GitHub account in Accounts.</Text>
            }
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.card} onPress={() => void openMRDetail(item)}>
                <Text style={styles.cardMeta}>
                  {item.projectName} • !{item.iid}
                </Text>
                <Text style={styles.cardTitle}>{item.title}</Text>
                <View style={styles.badgeRow}>
                  <Text
                    style={[
                      styles.badge,
                      item.readyToMerge ? styles.badgeGreen : styles.badgeAmber,
                    ]}
                  >
                    {item.readyToMerge ? 'Ready to Merge' : 'In Review'}
                  </Text>
                  <Text style={styles.badgeInfo}>
                    Approvals {item.approvalsCount}/{Math.max(1, item.approvalsRequired)}
                  </Text>
                  <Text style={styles.badgeInfo}>CI: {item.pipelineStatus}</Text>
                </View>
              </TouchableOpacity>
            )}
          />
        </View>
      )}

      {tab === 'inbox' && (
        <FlatList
          style={styles.body}
          data={notifications}
          keyExtractor={(item) => item.id}
          ListEmptyComponent={<Text style={styles.empty}>No notifications yet.</Text>}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardMeta}>{item.body}</Text>
            </View>
          )}
        />
      )}

      {tab === 'accounts' && (
        <ScrollView style={styles.body}>
          {accounts.map((a) => (
            <View key={a.id} style={styles.card}>
              <Text style={styles.cardTitle}>
                {a.name} ({a.provider})
              </Text>
              <Text style={styles.cardMeta}>{a.baseUrl}</Text>
            </View>
          ))}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Add GitLab / GitHub Account</Text>
            <View style={styles.filterRow}>
              <TouchableOpacity
                style={[styles.pill, provider === 'gitlab' && styles.pillActive]}
                onPress={() => {
                  setProvider('gitlab');
                  setBaseUrl('https://gitlab.com');
                }}
              >
                <Text style={styles.pillText}>GitLab</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.pill, provider === 'github' && styles.pillActive]}
                onPress={() => {
                  setProvider('github');
                  setBaseUrl('https://api.github.com');
                }}
              >
                <Text style={styles.pillText}>GitHub</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.input}
              placeholder="Label (e.g. Company)"
              placeholderTextColor="#6b7280"
              value={label}
              onChangeText={setLabel}
            />
            <TextInput
              style={styles.input}
              placeholder="Base URL"
              placeholderTextColor="#6b7280"
              value={baseUrl}
              onChangeText={setBaseUrl}
            />
            <TextInput
              style={styles.input}
              placeholder="Personal Access Token"
              placeholderTextColor="#6b7280"
              secureTextEntry
              value={token}
              onChangeText={setToken}
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={() => void handleAddAccount()}>
              <Text style={styles.primaryBtnText}>Save Account</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}

      {/* Bottom Tab Bar */}
      <View style={styles.tabBar}>
        {(['mrs', 'inbox', 'accounts'] as Tab[]).map((t) => (
          <TouchableOpacity key={t} style={styles.tabItem} onPress={() => setTab(t)}>
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === 'mrs' ? 'MRs' : t === 'inbox' ? `Inbox (${notifications.length})` : 'Accounts'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* MR Detail Modal */}
      <Modal visible={Boolean(selectedMR)} animationType="slide" onRequestClose={() => setSelectedMR(null)}>
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              !{selectedMR?.iid} {selectedMR?.title}
            </Text>
            <TouchableOpacity onPress={() => setSelectedMR(null)}>
              <Text style={styles.btnText}>Close</Text>
            </TouchableOpacity>
          </View>
          {selectedMR && (
            <ScrollView style={styles.body}>
              <Text style={styles.cardMeta}>
                {selectedMR.sourceBranch} → {selectedMR.targetBranch}
              </Text>

              <View style={styles.badgeRow}>
                <TouchableOpacity
                  style={styles.refreshBtn}
                  onPress={async () => {
                    const acc = accounts.find((a) => a.id === selectedMR.accountId);
                    if (acc) {
                      await createProvider(acc).approveMergeRequest(selectedMR.projectId, selectedMR.iid);
                      await refresh();
                    }
                  }}
                >
                  <Text style={styles.btnText}>Approve</Text>
                </TouchableOpacity>
                {selectedMR.readyToMerge && (
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: theme.tokens.colors.success }]}
                    onPress={async () => {
                      const acc = accounts.find((a) => a.id === selectedMR.accountId);
                      if (acc) {
                        await createProvider(acc).mergeMergeRequest(selectedMR.projectId, selectedMR.iid);
                        setSelectedMR(null);
                        await refresh();
                      }
                    }}
                  >
                    <Text style={styles.primaryBtnText}>Merge</Text>
                  </TouchableOpacity>
                )}
              </View>

              <Text style={[styles.cardTitle, { marginTop: 12 }]}>Tag Reviewers</Text>
              <View style={styles.badgeRow}>
                {members.slice(0, 12).map((u) => {
                  const tagged = selectedMR.reviewers.some((r) => r.user.id === u.id);
                  return (
                    <TouchableOpacity
                      key={u.id}
                      style={[styles.pill, tagged && styles.pillActive]}
                      onPress={() => void handleTagReviewer(u)}
                    >
                      <Text style={styles.pillText}>@{u.username}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.cardTitle, { marginTop: 12 }]}>Changed Files ({diffs.length})</Text>
              {diffs.map((d) => (
                <View key={d.newPath} style={styles.card}>
                  <Text style={styles.cardTitle}>{d.newPath}</Text>
                  <Text style={styles.diffText}>{d.diff.slice(0, 800)}</Text>
                </View>
              ))}
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function makeStyles(c: ThemeTokens['colors']) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: 14,
      backgroundColor: c.surface,
      borderBottomWidth: 1,
      borderBottomColor: c.borderSubtle,
    },
    logo: { color: c.primary, fontSize: 18, fontWeight: '700' },
    body: { flex: 1, padding: 12 },
    filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    pill: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: c.surfaceRaised,
      borderWidth: 1,
      borderColor: c.border,
    },
    pillActive: { backgroundColor: c.primary, borderColor: c.primary },
    pillText: { color: c.foreground, fontSize: 12, fontWeight: '600' },
    card: {
      backgroundColor: c.surface,
      borderRadius: 10,
      padding: 12,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: c.borderSubtle,
      gap: 6,
    },
    cardMeta: { color: c.mutedForeground, fontSize: 12 },
    cardTitle: { color: c.foreground, fontSize: 14, fontWeight: '600' },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
    badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, fontSize: 11, fontWeight: '600' },
    badgeGreen: { backgroundColor: `${c.success}26`, color: c.success },
    badgeAmber: { backgroundColor: `${c.warning}26`, color: c.warning },
    badgeInfo: { color: c.info, fontSize: 11 },
    input: {
      backgroundColor: c.background,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 8,
      padding: 10,
      color: c.foreground,
      marginBottom: 8,
    },
    refreshBtn: { backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
    primaryBtn: { backgroundColor: c.primary, padding: 10, borderRadius: 8, alignItems: 'center' },
    primaryBtnText: { color: c.primaryForeground, fontWeight: '600', fontSize: 13 },
    btnText: { color: c.foreground, fontWeight: '600', fontSize: 13 },
    empty: { color: c.mutedForeground, textAlign: 'center', marginTop: 40 },
    diffText: { color: c.mutedForeground, fontFamily: 'monospace', fontSize: 11 },
    tabBar: {
      flexDirection: 'row',
      backgroundColor: c.surface,
      borderTopWidth: 1,
      borderTopColor: c.borderSubtle,
    },
    tabItem: { flex: 1, padding: 14, alignItems: 'center' },
    tabText: { color: c.mutedForeground, fontWeight: '600' },
    tabTextActive: { color: c.primary },
  });
}
