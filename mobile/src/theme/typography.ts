import { StyleSheet } from 'react-native';
import { Colors } from './colors';

export const Typography = StyleSheet.create({
  h1: {
    fontFamily: 'Inter-Bold',
    fontSize: 28,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  h2: {
    fontFamily: 'Inter-SemiBold',
    fontSize: 22,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  h3: {
    fontFamily: 'Inter-SemiBold',
    fontSize: 18,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  body: {
    fontFamily: 'Inter-Regular',
    fontSize: 15,
    color: Colors.textPrimary,
  },
  bodySmall: {
    fontFamily: 'Inter-Regular',
    fontSize: 13,
    color: Colors.textSecondary,
  },
  caption: {
    fontFamily: 'Inter-Regular',
    fontSize: 11,
    color: Colors.textMuted,
  },
  mono: {
    fontFamily: 'JetBrainsMono-Regular',
    fontSize: 13,
    color: Colors.textPrimary,
  },
  monoSmall: {
    fontFamily: 'JetBrainsMono-Regular',
    fontSize: 11,
    color: Colors.textSecondary,
  },
  label: {
    fontFamily: 'Inter-Medium',
    fontSize: 12,
    fontWeight: '500',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: Colors.textSecondary,
  },
});
