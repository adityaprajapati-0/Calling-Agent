import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  LayoutAnimation,
  UIManager,
  Platform,
} from 'react-native';
import { Colors, getCategoryColor, getActionColor } from '../theme/colors';
import { CategoryBadge } from './CategoryBadge';
import { AppIcon } from './AppIcon';
import type { CallRecord } from '../store';

if (Platform.OS === 'android') {
  UIManager.setLayoutAnimationEnabledExperimental?.(true);
}

const formatTime = (iso: string): string => {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60)  return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const ACTION_META: Record<string, { label: string; icon: string }> = {
  blocked:       { label: 'Blocked',   icon: 'block'        },
  forwarded:     { label: 'Forwarded', icon: 'call-made'    },
  user_accepted: { label: 'Accepted',  icon: 'call'         },
  user_rejected: { label: 'Rejected',  icon: 'call-end'     },
  timeout:       { label: 'Timeout',   icon: 'access-time'  },
};

interface Props {
  call:     CallRecord;
  onReport?: (call: CallRecord) => void;
  onDelete?: (id: string)        => void;
}

export const CallCard: React.FC<Props> = ({ call, onReport, onDelete }) => {
  const [expanded, setExpanded] = useState(false);

  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((v) => !v);
  };

  const categoryColor = getCategoryColor(call.classification);
  const actionColor   = getActionColor(call.action_taken);
  const meta          = ACTION_META[call.action_taken] ?? { label: call.action_taken, icon: 'phone' };

  return (
    <TouchableOpacity style={styles.card} onPress={toggle} activeOpacity={0.85}>
      {/* Left accent bar */}
      <View style={[styles.accentBar, { backgroundColor: categoryColor }]} />

      <View style={styles.inner}>
        {/* ── Row 1: Number + Action ─────────────────────────── */}
        <View style={styles.topRow}>
          <View style={styles.avatarWrap}>
            <AppIcon name="person" size={22} color={Colors.textSecondary} />
          </View>
          <View style={styles.numberCol}>
            <Text style={styles.number}>{call.caller_number}</Text>
            <CategoryBadge category={call.classification} size="sm" />
          </View>
          <View style={styles.rightCol}>
            <View style={[styles.actionPill, { backgroundColor: `${actionColor}15`, borderColor: actionColor }]}>
              <AppIcon name={meta.icon as any} size={12} color={actionColor} />
              <Text style={[styles.actionText, { color: actionColor }]}>{meta.label}</Text>
            </View>
            <Text style={styles.time}>{formatTime(call.created_at)}</Text>
          </View>
        </View>

        {/* ── AI Summary ─────────────────────────────────────── */}
        {call.ai_summary ? (
          <Text style={styles.summary} numberOfLines={expanded ? undefined : 1}>
            {call.ai_summary}
          </Text>
        ) : null}

        {/* ── Expanded Details ───────────────────────────────── */}
        {expanded && (
          <View style={styles.expanded}>
            {call.confidence ? (
              <View style={styles.confidenceRow}>
                <Text style={styles.metaLabel}>Confidence</Text>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${Math.round(call.confidence * 100)}%`, backgroundColor: categoryColor }]} />
                </View>
                <Text style={[styles.metaValue, { color: categoryColor }]}>
                  {Math.round(call.confidence * 100)}%
                </Text>
              </View>
            ) : null}

            {call.transcript ? (
              <View style={styles.transcriptBox}>
                <Text style={styles.metaLabel}>TRANSCRIPT</Text>
                <Text style={styles.transcriptText}>{call.transcript}</Text>
              </View>
            ) : null}

            <View style={styles.actions}>
              {onReport && (
                <TouchableOpacity
                  style={[styles.actionBtn, { borderColor: Colors.warning, backgroundColor: Colors.warningDim }]}
                  onPress={() => onReport(call)}>
                  <AppIcon name="flag" size={14} color={Colors.warning} />
                  <Text style={[styles.actionBtnText, { color: Colors.warning }]}>Report</Text>
                </TouchableOpacity>
              )}
              {onDelete && (
                <TouchableOpacity
                  style={[styles.actionBtn, { borderColor: Colors.danger, backgroundColor: Colors.dangerDim }]}
                  onPress={() => onDelete(call.id)}>
                  <AppIcon name="delete" size={14} color={Colors.danger} />
                  <Text style={[styles.actionBtnText, { color: Colors.danger }]}>Delete</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* Expand hint */}
        <View style={styles.expandRow}>
          <AppIcon name={expanded ? 'keyboard-arrow-up' : 'keyboard-arrow-down'} size={16} color={Colors.textMuted} />
          <Text style={styles.expandHint}>{expanded ? 'Less' : 'Details'}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: 14,
    marginBottom: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  accentBar: { width: 4 },
  inner:     { flex: 1, padding: 14 },

  topRow:    { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8, gap: 10 },
  avatarWrap:{
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: Colors.background,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: Colors.border,
  },
  numberCol: { flex: 1, gap: 5 },
  number:    { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  rightCol:  { alignItems: 'flex-end', gap: 4 },
  actionPill:{
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: 20, borderWidth: 1,
  },
  actionText:{ fontSize: 11, fontWeight: '700' },
  time:      { fontSize: 11, color: Colors.textMuted },

  summary: { fontSize: 13, color: Colors.textSecondary, lineHeight: 18, marginBottom: 4 },

  expanded:       { marginTop: 10, gap: 12 },
  confidenceRow:  { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaLabel:      { fontSize: 10, color: Colors.textMuted, letterSpacing: 0.5, textTransform: 'uppercase', width: 80 },
  metaValue:      { fontSize: 12, fontWeight: '700', width: 36, textAlign: 'right' },
  barTrack:       { flex: 1, height: 5, backgroundColor: Colors.border, borderRadius: 3, overflow: 'hidden' },
  barFill:        { height: 5, borderRadius: 3 },
  transcriptBox:  { gap: 6 },
  transcriptText: {
    fontSize: 13, color: Colors.textSecondary, lineHeight: 18,
    backgroundColor: Colors.background, borderRadius: 8, padding: 10,
    borderWidth: 1, borderColor: Colors.border,
  },

  actions:       { flexDirection: 'row', gap: 8 },
  actionBtn:     { flex: 1, flexDirection: 'row', gap: 6, paddingVertical: 8, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  actionBtnText: { fontSize: 12, fontWeight: '700' },

  expandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 8, gap: 2 },
  expandHint:{ fontSize: 11, color: Colors.textMuted, textAlign: 'center' },
});
