import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Alert,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from '../store';
import { callsApi, spamApi } from '../services/api';
import { CallCard } from '../components/CallCard';
import { Colors } from '../theme/colors';
import { AppIcon } from '../components/AppIcon';
import type { CallRecord } from '../store';

type FilterTab = 'all' | 'blocked' | 'forwarded' | 'unknown';

const FILTER_TABS: { key: FilterTab; label: string; icon: string }[] = [
  { key: 'all',       label: 'All',     icon: 'list'          },
  { key: 'blocked',   label: 'Spam',    icon: 'block'         },
  { key: 'forwarded', label: 'Passed',  icon: 'check-circle'  },
  { key: 'unknown',   label: 'Unknown', icon: 'help-outline'  },
];

export const HistoryScreen: React.FC = () => {
  const { callHistory, setCallHistory, removeCall } = useStore();
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);

  const loadCalls = useCallback(async (reset = false) => {
    if (loading) return;
    setLoading(true);
    try {
      const nextPage = reset ? 1 : page;
      const params: Record<string, string | number> = { page: nextPage, limit: 20 };
      if (activeFilter !== 'all') params.action = activeFilter;
      const res = await callsApi.list(params);
      const newCalls: CallRecord[] = res.data.data;
      if (reset) {
        setCallHistory(newCalls);
        setPage(2);
      } else {
        setCallHistory([...callHistory, ...newCalls]);
        setPage((p) => p + 1);
      }
      setHasMore(newCalls.length === 20);
    } catch {}
    setLoading(false);
  }, [loading, page, activeFilter, callHistory, setCallHistory]);

  useEffect(() => { loadCalls(true); }, [activeFilter]);

  const handleDelete = (id: string) => {
    Alert.alert('Delete Record', 'Remove this call from history?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await callsApi.delete(id); removeCall(id); } },
    ]);
  };

  const handleReport = (call: CallRecord) => {
    Alert.alert('Report Spam', `Report ${call.caller_number} as spam?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        onPress: async () => {
          await spamApi.report({ phone_number: call.caller_number, category: call.classification });
          Alert.alert('Reported', 'Thanks! This number has been reported.');
        },
      },
    ]);
  };

  const filtered = callHistory.filter((c) => {
    if (search) return c.caller_number.includes(search) || c.ai_summary?.toLowerCase().includes(search.toLowerCase());
    return true;
  });

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" backgroundColor={Colors.surface} />

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Call History</Text>
        <View style={styles.headerRight}>
          <AppIcon name="history" size={22} color={Colors.primary} />
        </View>
      </View>

      {/* Search */}
      <View style={styles.searchWrap}>
        <AppIcon name="search" size={18} color={Colors.textMuted} style={{ marginRight: 8 }} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search number or summary…"
          placeholderTextColor={Colors.textMuted}
          value={search}
          onChangeText={setSearch}
          keyboardType="phone-pad"
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch('')}>
            <AppIcon name="close" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterRow}>
        {FILTER_TABS.map((tab) => {
          const active = activeFilter === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.filterTab, active && styles.filterTabActive]}
              onPress={() => setActiveFilter(tab.key)}>
              <AppIcon
                name={tab.icon as any}
                size={14}
                color={active ? Colors.primary : Colors.textMuted}
              />
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <CallCard call={item} onReport={handleReport} onDelete={handleDelete} />
        )}
        onEndReached={() => hasMore && loadCalls()}
        onEndReachedThreshold={0.3}
        ListEmptyComponent={
          <View style={styles.empty}>
            <View style={styles.emptyIconWrap}>
              <AppIcon name="history" size={32} color={Colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>No calls found</Text>
            <Text style={styles.emptySubtitle}>Screened calls will appear here</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },

  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  title:       { fontSize: 22, fontWeight: '700', color: Colors.textPrimary },
  headerRight: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },

  // Search
  searchWrap: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.surface,
    marginHorizontal: 16, marginVertical: 12,
    paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 14, borderWidth: 1, borderColor: Colors.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05, shadowRadius: 3, elevation: 1,
  },
  searchInput: { flex: 1, fontSize: 14, color: Colors.textPrimary, padding: 0 },

  // Filters
  filterRow: { flexDirection: 'row', paddingHorizontal: 16, gap: 8, marginBottom: 12 },
  filterTab: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 4, paddingVertical: 8, borderRadius: 10,
    borderWidth: 1, borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  filterTabActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  filterText:      { fontSize: 12, color: Colors.textSecondary, fontWeight: '600' },
  filterTextActive:{ color: Colors.primary },

  list: { paddingHorizontal: 16, paddingBottom: 40, paddingTop: 4 },

  empty:        { alignItems: 'center', paddingVertical: 60 },
  emptyIconWrap:{ width: 64, height: 64, borderRadius: 32, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle:   { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 6 },
  emptySubtitle:{ fontSize: 13, color: Colors.textSecondary },
});
