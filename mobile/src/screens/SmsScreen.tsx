import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  StatusBar,
  PermissionsAndroid,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeModules } from 'react-native';
import { AppIcon } from '../components/AppIcon';
import { SenderSuffixBadge } from '../components/SenderSuffixBadge';
import { ThreatBadge } from '../components/ThreatBadge';
import { CategoryBadge } from '../components/CategoryBadge';
import { Colors } from '../theme/colors';
import type { ClassifiedSms, SmsSenderChannel, SmsThreatType } from '../utils/smsTypes';

const { SmsModule, IntentClassifierModule } = NativeModules;

function mapRow(raw: Record<string, unknown>): ClassifiedSms {
  return {
    id:              String(raw.id ?? raw.sender),
    sender:          String(raw.sender ?? ''),
    body:            String(raw.body ?? ''),
    date:            Number(raw.date ?? 0),
    threatType:      (raw.threatType as SmsThreatType) ?? 'safe',
    contentCategory: String(raw.contentCategory ?? 'unknown'),
    senderChannel:   (raw.senderChannel as SmsSenderChannel) ?? 'unknown',
    suffix:          raw.suffix ? String(raw.suffix) : null,
    suffixLabel:     String(raw.suffixLabel ?? ''),
    riskScore:       Number(raw.riskScore ?? 0),
    confidence:      Number(raw.confidence ?? 0),
    flags:           Array.isArray(raw.flags) ? (raw.flags as string[]) : [],
    displayHeader:   String(raw.displayHeader ?? raw.sender ?? ''),
  };
}

export const SmsScreen: React.FC = () => {
  const [messages, setMessages] = useState<ClassifiedSms[]>([]);
  const [loading, setLoading] = useState(true);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [filter, setFilter] = useState<'all' | 'risk'>('all');

  const requestPermission = async (): Promise<boolean> => {
    const has = await SmsModule?.hasSmsPermission?.();
    if (has) return true;
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.READ_SMS,
      { title: 'SMS access', message: 'Spamify needs SMS read access to scan and classify messages on-device.', buttonPositive: 'Allow', buttonNegative: 'Deny' },
    );
    return result === PermissionsAndroid.RESULTS.GRANTED;
  };

  const scan = useCallback(async () => {
    setLoading(true);
    setPermissionDenied(false);
    try {
      const ok = await requestPermission();
      if (!ok) { setPermissionDenied(true); setMessages([]); return; }
      await IntentClassifierModule?.loadModel?.().catch(() => {});
      const rows = await SmsModule?.scanInbox?.(50);
      setMessages((rows ?? []).map((r: Record<string, unknown>) => mapRow(r)));
    } catch { setMessages([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { scan(); }, [scan]);

  const displayed = filter === 'risk'
    ? messages.filter((m) => m.threatType !== 'safe' || m.riskScore >= 0.5)
    : messages;

  const riskCount = messages.filter((m) => m.threatType !== 'safe').length;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" backgroundColor={Colors.surface} />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>SMS Shield</Text>
          <Text style={styles.subtitle}>AI-powered inbox scanner</Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={scan} disabled={loading}>
          <AppIcon name="refresh" size={20} color={Colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Filter Pills */}
      <View style={styles.filterRow}>
        <TouchableOpacity
          style={[styles.filterChip, filter === 'all' && styles.filterActive]}
          onPress={() => setFilter('all')}>
          <AppIcon name="inbox" size={14} color={filter === 'all' ? Colors.primary : Colors.textMuted} />
          <Text style={[styles.filterText, filter === 'all' && styles.filterTextActive]}>
            All ({messages.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, filter === 'risk' && styles.filterActive]}
          onPress={() => setFilter('risk')}>
          <AppIcon name="warning" size={14} color={filter === 'risk' ? Colors.danger : Colors.textMuted} />
          <Text style={[styles.filterText, filter === 'risk' && styles.filterTextActive, filter === 'risk' && { color: Colors.danger }]}>
            Risky ({riskCount})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Permission Banner */}
      {permissionDenied && (
        <View style={styles.banner}>
          <AppIcon name="sms-failed" size={20} color={Colors.warning} />
          <Text style={styles.bannerText}>SMS permission required to scan inbox.</Text>
          <TouchableOpacity onPress={scan}>
            <Text style={styles.bannerLink}>Grant →</Text>
          </TouchableOpacity>
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.primary} size="large" />
          <Text style={styles.loadingText}>Scanning inbox with AI…</Text>
        </View>
      ) : (
        <FlatList
          data={displayed}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={scan} tintColor={Colors.primary} />}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.center}>
              <View style={styles.emptyIconWrap}>
                <AppIcon name="inbox" size={32} color={Colors.primary} />
              </View>
              <Text style={styles.emptyTitle}>No messages</Text>
              <Text style={styles.emptySubtitle}>Pull down to refresh</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={[styles.card, item.threatType !== 'safe' && styles.cardRisk]}>
              <SenderSuffixBadge sender={item.sender} suffix={item.suffix} channel={item.senderChannel} />
              <Text style={styles.body} numberOfLines={3}>{item.body}</Text>
              <View style={styles.badges}>
                <ThreatBadge threatType={item.threatType} riskScore={item.riskScore} />
                <CategoryBadge category={item.contentCategory} size="sm" />
              </View>
              {item.suffix && (
                <Text style={styles.suffixHint}>Tag ·{item.suffix} = {item.suffixLabel}</Text>
              )}
              <Text style={styles.date}>{formatDate(item.date)}</Text>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
};

function formatDate(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleString();
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },

  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  title:    { fontSize: 22, fontWeight: '700', color: Colors.textPrimary },
  subtitle: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  refreshBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },

  filterRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  filterChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 20, borderWidth: 1, borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  filterActive:      { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  filterText:        { fontSize: 13, color: Colors.textSecondary, fontWeight: '600' },
  filterTextActive:  { color: Colors.primary },

  banner: {
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8,
    marginHorizontal: 16, marginBottom: 12, padding: 12,
    backgroundColor: Colors.warningDim, borderRadius: 12,
    borderWidth: 1, borderColor: Colors.warning,
  },
  bannerText: { flex: 1, fontSize: 13, color: Colors.textPrimary },
  bannerLink: { fontSize: 13, color: Colors.primary, fontWeight: '700' },

  list: { paddingHorizontal: 16, paddingBottom: 24, paddingTop: 4 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 14, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: Colors.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05, shadowRadius: 3, elevation: 1,
  },
  cardRisk: { borderColor: Colors.danger, borderLeftWidth: 3 },

  body:       { fontSize: 14, color: Colors.textSecondary, lineHeight: 20, marginBottom: 10 },
  badges:     { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  suffixHint: { fontSize: 11, color: Colors.textMuted, marginTop: 8 },
  date:       { fontSize: 11, color: Colors.textMuted, marginTop: 6 },

  center:       { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 60 },
  emptyIconWrap:{ width: 64, height: 64, borderRadius: 32, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle:   { marginTop: 0, fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 6 },
  emptySubtitle:{ fontSize: 13, color: Colors.textSecondary },
  loadingText:  { marginTop: 12, color: Colors.textSecondary, fontSize: 14 },
});
