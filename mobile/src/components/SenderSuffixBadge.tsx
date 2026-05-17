import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import type { SmsSenderChannel } from '../utils/smsTypes';
import { CHANNEL_LABELS } from '../utils/smsTypes';

const CHANNEL_COLORS: Record<SmsSenderChannel, string> = {
  private: Colors.personal,
  government: Colors.warning,
  service: Colors.success,
  promotional: Colors.promotional,
  transactional: Colors.business,
  unknown: Colors.unknown,
};

interface Props {
  sender: string;
  suffix: string | null;
  channel: SmsSenderChannel;
}

export const SenderSuffixBadge: React.FC<Props> = ({ sender, suffix, channel }) => {
  const color = CHANNEL_COLORS[channel] ?? Colors.unknown;
  const header = suffix ? formatHeader(sender, suffix) : sender;

  return (
    <View style={styles.row}>
      <Text style={styles.sender} numberOfLines={1}>{header}</Text>
      {suffix ? (
        <View style={[styles.suffixBadge, { borderColor: color, backgroundColor: `${color}18` }]}>
          <Text style={[styles.suffixText, { color }]}>{suffix}</Text>
        </View>
      ) : null}
      <View style={[styles.channelBadge, { backgroundColor: `${color}15` }]}>
        <Text style={[styles.channelText, { color }]}>{CHANNEL_LABELS[channel]}</Text>
      </View>
    </View>
  );
};

function formatHeader(sender: string, suffix: string): string {
  const upper = sender.toUpperCase();
  if (upper.endsWith(`-${suffix.toUpperCase()}`)) return sender;
  return `${sender}-${suffix}`;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  sender: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, flexShrink: 1 },
  suffixBadge: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  suffixText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  channelBadge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  channelText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
});
