import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  StatusBar,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useStore } from '../store';
import { callSocket } from '../services/websocket';
import { callsApi } from '../services/api';
import { AppIcon } from '../components/AppIcon';
import { RootStackParamList } from '../navigation/AppNavigator';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// ── Theme ────────────────────────────────────────────────────────────────────
const TC = {
  // Truecaller-inspired white/blue palette
  bg: '#FFFFFF',
  surface: '#F4F6FA',
  surfaceCard: '#FFFFFF',
  primary: '#1A73E8',          // Google Blue (Truecaller uses it)
  primaryLight: '#E8F0FE',
  primaryDark: '#1557B0',
  accent: '#0D47A1',
  danger: '#E53935',
  dangerLight: '#FFEBEE',
  success: '#2E7D32',
  successLight: '#E8F5E9',
  aiPurple: '#6750A4',
  aiPurpleLight: '#F3EEFF',
  textPrimary: '#0D1117',
  textSecondary: '#5F6368',
  textMuted: '#9AA0A6',
  border: '#DADCE0',
  shadow: 'rgba(0,0,0,0.10)',
  spamLow: '#2E7D32',
  spamMedium: '#F9A825',
  spamHigh: '#E53935',
};

const URGENCY_COLORS: Record<string, { bg: string; text: string; dot: string }> = {
  LOW:      { bg: TC.successLight,   text: TC.success,   dot: TC.success },
  MEDIUM:   { bg: '#FFF8E1',         text: '#F57F17',    dot: '#F9A825' },
  HIGH:     { bg: TC.dangerLight,    text: TC.danger,    dot: TC.danger },
  CRITICAL: { bg: '#FCE4EC',         text: '#880E4F',    dot: '#E91E63' },
};

const getUrgencyLevel = (score: number): string => {
  if (score >= 0.9) return 'CRITICAL';
  if (score >= 0.6) return 'HIGH';
  if (score >= 0.3) return 'MEDIUM';
  return 'LOW';
};

const getSpamLabel = (pct: number): { label: string; color: string; bg: string } => {
  if (pct >= 70) return { label: 'HIGH SPAM RISK', color: TC.danger,      bg: TC.dangerLight };
  if (pct >= 40) return { label: 'POSSIBLE SPAM',  color: '#F57F17',      bg: '#FFF8E1' };
  return             { label: 'LIKELY SAFE',        color: TC.success,     bg: TC.successLight };
};

// ─────────────────────────────────────────────────────────────────────────────

type Nav  = NativeStackNavigationProp<RootStackParamList, 'LiveCall'>;
type Route = RouteProp<RootStackParamList, 'LiveCall'>;

export const LiveCallScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const route      = useRoute<Route>();

  const { liveCall, setLiveCall, resetLiveCall } = useStore();

  // ── Sync navigation params → store on mount ───────────────────────────────
  useEffect(() => {
    if (route.params?.callId || route.params?.callerNumber) {
      setLiveCall({
        callId:       route.params.callId       ?? liveCall.callId,
        callerNumber: route.params.callerNumber ?? liveCall.callerNumber,
        isActive:     true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.callId, route.params?.callerNumber]);

  const scrollRef = useRef<ScrollView>(null);
  const barAnim   = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const ringAnim  = useRef(new Animated.Value(1)).current;
  const ring2Anim = useRef(new Animated.Value(1)).current;

  // Bar animation
  useEffect(() => {
    Animated.spring(barAnim, {
      toValue:         liveCall.spamProbability,
      useNativeDriver: false,
      tension:         60,
      friction:        10,
    }).start();
  }, [liveCall.spamProbability]);

  // Icon pulse
  useEffect(() => {
    const p = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.06, duration: 900,  useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1,    duration: 900,  useNativeDriver: true }),
      ])
    );
    p.start();
    return () => p.stop();
  }, []);

  // Ring wave animations
  useEffect(() => {
    const r1 = Animated.loop(
      Animated.sequence([
        Animated.timing(ringAnim,  { toValue: 1.5, duration: 1400, useNativeDriver: true }),
        Animated.timing(ringAnim,  { toValue: 1,   duration: 0,    useNativeDriver: true }),
      ])
    );
    const r2 = Animated.loop(
      Animated.sequence([
        Animated.delay(700),
        Animated.timing(ring2Anim, { toValue: 1.5, duration: 1400, useNativeDriver: true }),
        Animated.timing(ring2Anim, { toValue: 1,   duration: 0,    useNativeDriver: true }),
      ])
    );
    r1.start(); r2.start();
    return () => { r1.stop(); r2.stop(); };
  }, []);

  // WebSocket
  useEffect(() => {
    const callId = route.params?.callId ?? liveCall.callId;
    if (!callId) return;

    callSocket.connect(callId);
    const unsub = callSocket.onMessage((msg) => {
      if (msg.type === 'transcript_update' && msg.transcript) {
        setLiveCall({ transcript: msg.transcript as string });
        scrollRef.current?.scrollToEnd({ animated: true });
      }
      if (msg.type === 'classification_result' && msg.data) {
        const d = msg.data as Record<string, unknown>;
        setLiveCall({
          category:        d.category        as string,
          confidence:      d.confidence      as number,
          urgencyScore:    d.urgency_score   as number,
          spamProbability: (d.confidence as number) * 100,
        });
      }
    });

    return () => { unsub(); callSocket.disconnect(); };
  }, [route.params?.callId, liveCall.callId]);

  // ── Handlers ──────────────────────────────────────────────────────────────
  const callId = route.params?.callId ?? liveCall.callId;

  /** Safely dismiss this screen regardless of stack depth */
  const dismiss = () => {
    resetLiveCall();
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      // Navigated directly to LiveCall as root — go to Main tabs
      navigation.navigate('Main');
    }
  };

  const handleAccept = async () => {
    try {
      if (callId) {
        await callsApi.updateAction(callId, { action_taken: 'user_accepted' });
      }
    } catch (_) {
      // best-effort — still dismiss
    } finally {
      dismiss();
    }
  };

  const handleReject = async () => {
    try {
      if (callId) {
        await callsApi.updateAction(callId, { action_taken: 'user_rejected' });
      }
    } catch (_) {
      // best-effort — still dismiss
    } finally {
      dismiss();
    }
  };

  const handleAiContinue = async () => {
    setLiveCall({ turnCount: liveCall.turnCount + 1 });
    try {
      const response = await fetch('http://10.0.2.2:8000/classify/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          call_id: callId || `demo-${Date.now()}`,
          transcript: liveCall.transcript || "Listening...",
          caller_number: liveCall.callerNumber || "unknown",
          turn_count: liveCall.turnCount,
        }),
      });
      if (response.ok) {
        const result = await response.json();
        setLiveCall({
          category:        result.category,
          confidence:      result.confidence,
          urgencyScore:    result.urgency_score,
          spamProbability: result.confidence * 100,
        });
      }
    } catch (e) {
      // fallback if AI worker unavailable
    }

    // If no active call (pure UI test), dismiss too
    if (!callId) dismiss();
  };

  // ── Derived display values ────────────────────────────────────────────────
  const urgencyLevel  = getUrgencyLevel(liveCall.urgencyScore);
  const urgencyTheme  = URGENCY_COLORS[urgencyLevel];
  const spamPct       = Math.round(liveCall.spamProbability);
  const spamInfo      = getSpamLabel(spamPct);
  const callerDisplay = liveCall.callerNumber || route.params?.callerNumber || 'Unknown Number';

  const barWidth = barAnim.interpolate({
    inputRange:  [0, 100],
    outputRange: ['0%', '100%'],
  });
  const barColor =
    spamPct >= 70 ? TC.danger :
    spamPct >= 40 ? '#F9A825' :
    TC.primary;

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" backgroundColor={TC.bg} />

      {/* ── Header ─────────────────────────────────────────────────── */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <AppIcon name="shield" size={18} color={TC.primary} />
          <Text style={styles.headerTitle}>Spamify AI</Text>
        </View>
        <View style={[styles.liveBadge]}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>SCREENING</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Caller Card ──────────────────────────────────────────── */}
        <View style={styles.callerCard}>
          {/* Ripple rings */}
          <View style={styles.ringContainer}>
            <Animated.View
              style={[
                styles.ring,
                {
                  opacity: ringAnim.interpolate({ inputRange: [1, 1.5], outputRange: [0.35, 0] }),
                  transform: [{ scale: ringAnim }],
                },
              ]}
            />
            <Animated.View
              style={[
                styles.ring,
                {
                  opacity: ring2Anim.interpolate({ inputRange: [1, 1.5], outputRange: [0.25, 0] }),
                  transform: [{ scale: ring2Anim }],
                },
              ]}
            />
            {/* Avatar */}
            <Animated.View style={[styles.avatar, { transform: [{ scale: pulseAnim }] }]}>
              <AppIcon name="person" size={46} color="#FFFFFF" />
            </Animated.View>
          </View>

          <Text style={styles.callerNumber}>{callerDisplay}</Text>
          <Text style={styles.callerSub}>Incoming Call · Unknown Contact</Text>

          {/* Spam risk pill */}
          <View style={[styles.riskPill, { backgroundColor: spamInfo.bg }]}>
            <AppIcon
              name={spamPct >= 70 ? 'warning' : spamPct >= 40 ? 'info' : 'verified-user'}
              size={14}
              color={spamInfo.color}
            />
            <Text style={[styles.riskPillText, { color: spamInfo.color }]}>
              {spamInfo.label}
            </Text>
          </View>
        </View>

        {/* ── Spam Probability Bar ─────────────────────────────────── */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <AppIcon name="analytics" size={16} color={TC.primary} />
            <Text style={styles.cardTitle}>Spam Analysis</Text>
            <Text style={[styles.pctBadge, { color: barColor }]}>{spamPct}%</Text>
          </View>
          <View style={styles.barTrack}>
            <Animated.View style={[styles.barFill, { width: barWidth, backgroundColor: barColor }]} />
          </View>
          <View style={styles.barLabels}>
            <Text style={styles.barLabelLeft}>Safe</Text>
            <Text style={styles.barLabelRight}>Spam</Text>
          </View>
        </View>

        {/* ── Urgency + Category Row ───────────────────────────────── */}
        <View style={styles.rowCards}>
          <View style={[styles.halfCard]}>
            <Text style={styles.halfCardLabel}>URGENCY</Text>
            <View style={[styles.urgencyPill, { backgroundColor: urgencyTheme.bg }]}>
              <View style={[styles.urgencyDot, { backgroundColor: urgencyTheme.dot }]} />
              <Text style={[styles.urgencyText, { color: urgencyTheme.text }]}>
                {urgencyLevel}
              </Text>
            </View>
          </View>

          <View style={styles.halfCardDivider} />

          <View style={[styles.halfCard]}>
            <Text style={styles.halfCardLabel}>TURN</Text>
            <View style={[styles.urgencyPill, { backgroundColor: TC.primaryLight }]}>
              <AppIcon name="repeat" size={13} color={TC.primary} />
              <Text style={[styles.urgencyText, { color: TC.primary }]}>
                #{liveCall.turnCount}
              </Text>
            </View>
          </View>
        </View>

        {/* ── Live Transcript ──────────────────────────────────────── */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <AppIcon name="mic" size={16} color={TC.primary} />
            <Text style={styles.cardTitle}>Live Transcript</Text>
          </View>
          <ScrollView
            ref={scrollRef}
            style={styles.transcriptScroll}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
            {liveCall.transcript ? (
              <Text style={styles.transcriptText}>{liveCall.transcript}</Text>
            ) : (
              <View style={styles.transcriptEmpty}>
                <AppIcon name="hearing" size={28} color={TC.textMuted} />
                <Text style={styles.transcriptPlaceholder}>
                  Listening for caller…
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </ScrollView>

      {/* ── Action Buttons ───────────────────────────────────────────── */}
      <View style={styles.actionsContainer}>
        {/* AI Button — top center */}
        <TouchableOpacity
          style={styles.aiButton}
          onPress={handleAiContinue}
          activeOpacity={0.8}
          accessibilityLabel="Let AI answer"
          accessibilityRole="button"
        >
          <AppIcon name="smart-toy" size={22} color={TC.aiPurple} />
          <Text style={styles.aiButtonText}>AI Answer</Text>
        </TouchableOpacity>

        {/* Reject & Accept row */}
        <View style={styles.mainActions}>
          {/* Reject */}
          <View style={styles.actionWrap}>
            <TouchableOpacity
              style={[styles.circleBtn, styles.rejectBtn]}
              onPress={handleReject}
              activeOpacity={0.8}
              accessibilityLabel="Reject call"
              accessibilityRole="button"
            >
              <AppIcon name="call-end" size={32} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={styles.actionLabel}>Decline</Text>
          </View>

          {/* Accept */}
          <View style={styles.actionWrap}>
            <TouchableOpacity
              style={[styles.circleBtn, styles.acceptBtn]}
              onPress={handleAccept}
              activeOpacity={0.8}
              accessibilityLabel="Accept call"
              accessibilityRole="button"
            >
              <AppIcon name="call" size={32} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={styles.actionLabel}>Accept</Text>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
};

// ── Styles ───────────────────────────────────────────────────────────────────
const AVATAR_SIZE = 90;
const RING_SIZE   = AVATAR_SIZE * 1.5;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: TC.bg },

  // Header
  header: {
    flexDirection:    'row',
    alignItems:       'center',
    justifyContent:   'space-between',
    paddingHorizontal: 20,
    paddingVertical:  14,
    borderBottomWidth: 1,
    borderBottomColor: TC.border,
    backgroundColor:  TC.bg,
  },
  headerLeft:  { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { fontSize: 16, fontWeight: '700', color: TC.textPrimary, letterSpacing: 0.2 },
  liveBadge: {
    flexDirection:   'row',
    alignItems:      'center',
    gap:             6,
    backgroundColor: '#E8F0FE',
    paddingHorizontal: 12,
    paddingVertical:  5,
    borderRadius:    20,
  },
  liveDot: {
    width:        7,
    height:       7,
    borderRadius: 4,
    backgroundColor: TC.primary,
  },
  liveText: { fontSize: 11, fontWeight: '700', color: TC.primary, letterSpacing: 1 },

  // Scroll
  scroll:        { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, gap: 12 },

  // Caller card
  callerCard: {
    backgroundColor: TC.bg,
    borderRadius:    24,
    alignItems:      'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
    shadowColor:     TC.shadow,
    shadowOffset:    { width: 0, height: 4 },
    shadowOpacity:   1,
    shadowRadius:    16,
    elevation:       4,
    borderWidth:     1,
    borderColor:     TC.border,
    marginTop:       4,
  },
  ringContainer: {
    width:           RING_SIZE,
    height:          RING_SIZE,
    alignItems:      'center',
    justifyContent:  'center',
    marginBottom:    16,
  },
  ring: {
    position:     'absolute',
    width:        RING_SIZE,
    height:       RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth:  2,
    borderColor:  TC.primary,
  },
  avatar: {
    width:           AVATAR_SIZE,
    height:          AVATAR_SIZE,
    borderRadius:    AVATAR_SIZE / 2,
    backgroundColor: TC.primary,
    alignItems:      'center',
    justifyContent:  'center',
    shadowColor:     TC.primary,
    shadowOffset:    { width: 0, height: 6 },
    shadowOpacity:   0.4,
    shadowRadius:    12,
    elevation:       8,
  },
  callerNumber: {
    fontSize:    24,
    fontWeight:  '700',
    color:       TC.textPrimary,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  callerSub: {
    fontSize:    13,
    color:       TC.textSecondary,
    marginBottom: 16,
  },
  riskPill: {
    flexDirection:   'row',
    alignItems:      'center',
    gap:             6,
    paddingHorizontal: 14,
    paddingVertical:  7,
    borderRadius:    20,
  },
  riskPillText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8 },

  // Generic card
  card: {
    backgroundColor: TC.bg,
    borderRadius:    18,
    padding:         16,
    shadowColor:     TC.shadow,
    shadowOffset:    { width: 0, height: 2 },
    shadowOpacity:   1,
    shadowRadius:    8,
    elevation:       2,
    borderWidth:     1,
    borderColor:     TC.border,
  },
  cardHeader: {
    flexDirection:  'row',
    alignItems:     'center',
    gap:            8,
    marginBottom:   12,
  },
  cardTitle: { fontSize: 14, fontWeight: '600', color: TC.textPrimary, flex: 1 },
  pctBadge:  { fontSize: 18, fontWeight: '800' },

  // Bar
  barTrack: {
    height:           8,
    backgroundColor:  TC.surface,
    borderRadius:     4,
    overflow:         'hidden',
    marginBottom:     6,
  },
  barFill:       { height: 8, borderRadius: 4 },
  barLabels:     { flexDirection: 'row', justifyContent: 'space-between' },
  barLabelLeft:  { fontSize: 11, color: TC.textMuted },
  barLabelRight: { fontSize: 11, color: TC.textMuted },

  // Half cards row
  rowCards: {
    flexDirection:   'row',
    backgroundColor: TC.bg,
    borderRadius:    18,
    overflow:        'hidden',
    shadowColor:     TC.shadow,
    shadowOffset:    { width: 0, height: 2 },
    shadowOpacity:   1,
    shadowRadius:    8,
    elevation:       2,
    borderWidth:     1,
    borderColor:     TC.border,
  },
  halfCard:        { flex: 1, padding: 16, alignItems: 'center', gap: 8 },
  halfCardDivider: { width: 1, backgroundColor: TC.border },
  halfCardLabel: {
    fontSize:      10,
    fontWeight:    '700',
    color:         TC.textMuted,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  urgencyPill: {
    flexDirection:   'row',
    alignItems:      'center',
    gap:             6,
    paddingHorizontal: 12,
    paddingVertical:  5,
    borderRadius:    20,
  },
  urgencyDot:  { width: 7, height: 7, borderRadius: 4 },
  urgencyText: { fontSize: 13, fontWeight: '700' },

  // Transcript
  transcriptScroll: { maxHeight: 120 },
  transcriptEmpty:  { alignItems: 'center', gap: 8, paddingVertical: 12 },
  transcriptText: {
    fontSize:   14,
    color:      TC.textPrimary,
    lineHeight: 22,
  },
  transcriptPlaceholder: {
    fontSize:   13,
    color:      TC.textMuted,
    fontStyle:  'italic',
  },

  // ── Actions ──────────────────────────────────────────────────────────────
  actionsContainer: {
    paddingHorizontal: 24,
    paddingTop:        16,
    paddingBottom:     8,
    borderTopWidth:    1,
    borderTopColor:    TC.border,
    backgroundColor:   TC.bg,
    gap:               20,
  },

  // AI button
  aiButton: {
    flexDirection:   'row',
    alignItems:      'center',
    justifyContent:  'center',
    gap:             10,
    backgroundColor: TC.aiPurpleLight,
    borderRadius:    16,
    paddingVertical: 14,
    borderWidth:     1.5,
    borderColor:     TC.aiPurple,
  },
  aiButtonText: {
    fontSize:    16,
    fontWeight:  '700',
    color:       TC.aiPurple,
    letterSpacing: 0.3,
  },

  // Main action circles (Accept/Reject)
  mainActions: {
    flexDirection:   'row',
    justifyContent:  'space-evenly',
    alignItems:      'center',
    paddingBottom:   8,
  },
  actionWrap: { alignItems: 'center', gap: 8 },
  circleBtn: {
    width:           72,
    height:          72,
    borderRadius:    36,
    alignItems:      'center',
    justifyContent:  'center',
    shadowOffset:    { width: 0, height: 6 },
    shadowOpacity:   0.35,
    shadowRadius:    10,
    elevation:       8,
  },
  acceptBtn: {
    backgroundColor: TC.success,
    shadowColor:     TC.success,
  },
  rejectBtn: {
    backgroundColor: TC.danger,
    shadowColor:     TC.danger,
  },
  actionLabel: {
    fontSize:  13,
    fontWeight: '600',
    color:      TC.textSecondary,
  },
});
