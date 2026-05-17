import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  StyleSheet,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore, selectTrialExhausted } from '../store';
import { callsApi, usersApi } from '../services/api';
import { StatCard } from '../components/StatCard';
import { CallCard } from '../components/CallCard';
import { Colors } from '../theme/colors';
import { useDeviceFingerprint } from '../hooks/useDeviceFingerprint';
import { useNavigation } from '@react-navigation/native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList, TabParamList } from '../navigation/AppNavigator';
import { AppIcon } from '../components/AppIcon';

type NavProp = CompositeNavigationProp<
  BottomTabNavigationProp<TabParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export const HomeScreen: React.FC = () => {
  const { user, callHistory, aiProtectionEnabled, setCallHistory, setUser, setAiProtection } =
    useStore();
  const trialExhausted = useStore(selectTrialExhausted);
  const [refreshing, setRefreshing] = useState(false);
  const navigation = useNavigation<NavProp>();
  const deviceStatus = useDeviceFingerprint();

  const freePct = user.freeLimit > 0
    ? Math.min((user.aiCallsUsed / user.freeLimit) * 100, 100)
    : 0;

  const loadData = useCallback(async () => {
    try {
      const [profileRes, callsRes] = await Promise.all([
        usersApi.getMe(),
        callsApi.list({ limit: 20 }),
      ]);
      setUser({
        totalBlocked: parseInt(profileRes.data.stats?.total_blocked ?? '0'),
        totalForwarded: parseInt(profileRes.data.stats?.total_forwarded ?? '0'),
        plan: profileRes.data.plan,
        sensitivity: profileRes.data.sensitivity,
        cloudAiOn: profileRes.data.cloud_ai_on,
        localOnly: profileRes.data.local_only,
      });
      setCallHistory(callsRes.data.data);
    } catch {}
  }, [setCallHistory, setUser]);

  useEffect(() => { loadData(); }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const toggleProtection = async (val: boolean) => { setAiProtection(val); };

  const accuracy = 98;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" backgroundColor={Colors.surface} />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}>

        {/* ── Top Bar ─────────────────────────────────────────────── */}
        <View style={styles.topBar}>
          <View style={styles.logoRow}>
            <Text style={styles.appName}>Spamify AI</Text>
            <Text style={styles.appTagline}>Call Screener</Text>
          </View>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('Settings')}>
            <AppIcon name="settings" size={20} color={Colors.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* ── Stats Row ───────────────────────────────────────────── */}
        <View style={styles.statsRow}>
          <StatCard value={user.totalBlocked}   label="Blocked"   color={Colors.danger}  />
          <View style={{ width: 12 }} />
          <StatCard value={user.totalForwarded} label="Screened"  color={Colors.primary} />
        </View>

        {/* ── Free Tier Banner ────────────────────────────────────── */}
        {user.plan === 'free' && (
          <TouchableOpacity
            style={[styles.tierCard, trialExhausted && styles.tierCardExhausted]}
            onPress={() => navigation.navigate('Premium', { isPaywall: trialExhausted })}>
            <View style={styles.tierHeader}>
              <AppIcon
                name={trialExhausted ? 'lock' : 'stars'}
                size={16}
                color={trialExhausted ? Colors.danger : Colors.primary}
              />
              <Text style={[styles.tierLabel, trialExhausted && { color: Colors.danger }]}>
                {trialExhausted
                  ? 'AI screening paused — Upgrade to continue'
                  : `Free plan · ${user.aiCallsUsed} / ${user.freeLimit} AI screenings used`}
              </Text>
              <Text style={[styles.tierUpgrade, trialExhausted && { color: Colors.danger }]}>
                Upgrade →
              </Text>
            </View>
            <View style={styles.tierTrack}>
              <View
                style={[
                  styles.tierFill,
                  { width: `${freePct}%` as any },
                  freePct >= 90 && styles.tierFillDanger,
                ]}
              />
            </View>
          </TouchableOpacity>
        )}

        {/* ── AI Protection Card ──────────────────────────────────── */}
        <View style={styles.protectionCard}>
          <View style={styles.protectionTop}>
            <View style={[styles.protectionIcon, { backgroundColor: aiProtectionEnabled ? Colors.primaryLight : '#F5F5F5' }]}>
              <AppIcon name="shield" size={24} color={aiProtectionEnabled ? Colors.primary : Colors.textMuted} />
            </View>
            <View style={styles.protectionInfo}>
              <Text style={styles.protectionLabel}>AI Protection</Text>
              <View style={styles.statusRow}>
                <View style={[styles.dot, { backgroundColor: aiProtectionEnabled ? Colors.success : Colors.textMuted }]} />
                <Text style={[styles.statusText, { color: aiProtectionEnabled ? Colors.success : Colors.textMuted }]}>
                  {aiProtectionEnabled ? 'ACTIVE' : 'PAUSED'}
                </Text>
              </View>
            </View>
            <Switch
              value={aiProtectionEnabled}
              onValueChange={toggleProtection}
              thumbColor="#FFFFFF"
              trackColor={{ false: Colors.border, true: Colors.primary }}
            />
          </View>
          <View style={styles.accuracyRow}>
            <View style={styles.accuracyTrack}>
              <View style={[styles.accuracyFill, { width: `${accuracy}%` }]} />
            </View>
            <Text style={styles.accuracyText}>{accuracy}% accurate</Text>
          </View>
        </View>

        {/* ── Recent Calls ────────────────────────────────────────── */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Recent Calls</Text>
          <TouchableOpacity>
            <Text style={styles.seeAll}>See All →</Text>
          </TouchableOpacity>
        </View>

        {/* ── Talk with AI ─────────────────────────────────────────── */}
        <TouchableOpacity
          style={styles.talkBtn}
          onPress={() => navigation.navigate('TalkWithAi')}
          activeOpacity={0.88}>
          <View style={styles.talkBtnIcon}>
            <AppIcon name="smart-toy" size={20} color={Colors.primary} />
          </View>
          <View style={styles.talkBtnText}>
            <Text style={styles.talkBtnTitle}>Talk with AI</Text>
            <Text style={styles.talkBtnSub}>Ask about suspicious calls in real time</Text>
          </View>
          <AppIcon name="chevron-right" size={20} color={Colors.primary} />
        </TouchableOpacity>

        {callHistory.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIconWrap}>
              <AppIcon name="phone-missed" size={36} color={Colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>No calls screened yet</Text>
            <Text style={styles.emptySubtitle}>
              Spamify will automatically intercept and screen unknown callers
            </Text>
          </View>
        ) : (
          callHistory.slice(0, 10).map((call) => (
            <CallCard key={call.id} call={call} />
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe:    { flex: 1, backgroundColor: Colors.background },
  scroll:  { flex: 1 },
  content: { padding: 20, paddingBottom: 40 },

  // Top bar
  topBar:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  logoRow:    { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoIcon:   { width: 40, height: 40, borderRadius: 10 },
  appName:    { fontSize: 18, fontWeight: '700', color: Colors.textPrimary, lineHeight: 22 },
  appTagline: { fontSize: 11, color: Colors.textMuted, fontWeight: '500' },
  topActions: { flexDirection: 'row', gap: 8 },
  iconBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: Colors.surface,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: Colors.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06, shadowRadius: 4, elevation: 2,
  },

  // Stats
  statsRow: { flexDirection: 'row', marginBottom: 16 },

  // Tier
  tierCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14, padding: 14,
    borderWidth: 1, borderColor: Colors.border,
    marginBottom: 16,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05, shadowRadius: 4, elevation: 1,
  },
  tierCardExhausted: { borderColor: Colors.danger, backgroundColor: Colors.dangerDim },
  tierHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  tierLabel: { flex: 1, fontSize: 13, color: Colors.textSecondary, fontWeight: '500' },
  tierUpgrade: { fontSize: 13, color: Colors.primary, fontWeight: '700' },
  tierTrack: { height: 5, backgroundColor: Colors.border, borderRadius: 3, overflow: 'hidden' },
  tierFill: { height: 5, backgroundColor: Colors.primary, borderRadius: 3 },
  tierFillDanger: { backgroundColor: Colors.danger },

  // Protection card
  protectionCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16, padding: 18,
    borderWidth: 1, borderColor: Colors.border,
    marginBottom: 24,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06, shadowRadius: 6, elevation: 2,
  },
  protectionTop:  { flexDirection: 'row', alignItems: 'center', marginBottom: 16, gap: 12 },
  protectionIcon: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  protectionInfo: { flex: 1 },
  protectionLabel:{ fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
  statusRow:      { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot:            { width: 7, height: 7, borderRadius: 4 },
  statusText:     { fontSize: 12, fontWeight: '700', letterSpacing: 0.8 },
  accuracyRow:    { flexDirection: 'row', alignItems: 'center', gap: 10 },
  accuracyTrack:  { flex: 1, height: 6, backgroundColor: Colors.border, borderRadius: 3, overflow: 'hidden' },
  accuracyFill:   { height: 6, backgroundColor: Colors.primary, borderRadius: 3 },
  accuracyText:   { fontSize: 12, color: Colors.primary, fontWeight: '600', width: 90 },

  // Section
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle:  { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
  seeAll:        { fontSize: 13, color: Colors.primary, fontWeight: '600' },

  // Empty
  empty:        { alignItems: 'center', paddingVertical: 48 },
  emptyIconWrap:{ width: 72, height: 72, borderRadius: 36, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle:   { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 8 },
  emptySubtitle:{ fontSize: 13, color: Colors.textSecondary, textAlign: 'center', paddingHorizontal: 24, lineHeight: 20 },

  // Talk with AI button
  talkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    gap: 14,
    borderWidth: 1,
    borderColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.10,
    shadowRadius: 6,
    elevation: 3,
  },
  talkBtnIcon: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },
  talkBtnText: { flex: 1 },
  talkBtnTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 2 },
  talkBtnSub:   { fontSize: 12, color: Colors.textSecondary },
});
