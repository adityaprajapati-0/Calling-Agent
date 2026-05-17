import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon, IconName } from './AppIcon';
import { Colors } from '../theme/colors';
import { THREAT_LABELS, type SmsThreatType } from '../utils/smsTypes';

const THREAT_COLORS: Record<SmsThreatType, string> = {
  safe: Colors.success,
  otp: Colors.warning,
  phishing: Colors.danger,
  scam: Colors.danger,
  spam: Colors.promotional,
  suspicious: Colors.warning,
};

const THREAT_ICONS: Record<SmsThreatType, IconName> = {
  safe: 'verified-user',
  otp: 'pin',
  phishing: 'warning',
  scam: 'report',
  spam: 'block',
  suspicious: 'help-outline',
};

interface Props {
  threatType: SmsThreatType;
  riskScore: number;
}

export const ThreatBadge: React.FC<Props> = ({ threatType, riskScore }) => {
  const color = THREAT_COLORS[threatType] ?? Colors.unknown;
  return (
    <View style={[styles.badge, { borderColor: color, backgroundColor: `${color}18` }]}>
      <AppIcon name={THREAT_ICONS[threatType]} size={14} color={color} />
      <Text style={[styles.text, { color }]}>
        {THREAT_LABELS[threatType]} · {Math.round(riskScore * 100)}%
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  text: { fontSize: 11, fontWeight: '700' },
});
