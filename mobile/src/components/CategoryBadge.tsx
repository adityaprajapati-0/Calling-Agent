import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from './AppIcon';
import type { IconName } from './AppIcon';
import { Colors, getCategoryColor } from '../theme/colors';

const CATEGORY_ICONS: Record<string, IconName> = {
  scam: 'report',
  promotional: 'campaign',
  delivery: 'local-shipping',
  personal: 'person',
  emergency: 'emergency',
  banking: 'account-balance',
  business: 'business',
  important: 'priority-high',
  unknown: 'help-outline',
};

interface Props {
  category: string;
  size?: 'sm' | 'md';
}

export const CategoryBadge: React.FC<Props> = ({ category, size = 'md' }) => {
  const color = getCategoryColor(category);
  const icon = CATEGORY_ICONS[category] ?? 'help-outline';
  const label = category.toUpperCase();
  const iconSize = size === 'sm' ? 12 : 14;

  return (
    <View style={[styles.badge, { backgroundColor: `${color}22`, borderColor: color }, size === 'sm' && styles.small]}>
      <AppIcon name={icon} size={iconSize} color={color} />
      <Text style={[styles.text, { color }, size === 'sm' && styles.textSmall]}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  small: {
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  textSmall: {
    fontSize: 9,
  },
});
