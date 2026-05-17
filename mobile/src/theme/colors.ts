// ─────────────────────────────────────────────────────────────────────────────
// Spamify AI — Professional White + Blue Theme  (Truecaller-inspired)
// ─────────────────────────────────────────────────────────────────────────────

export const Colors = {
  // ── Backgrounds ────────────────────────────────────────────────────────────
  background:      '#F4F6FA',      // light grey page background
  surface:         '#FFFFFF',      // white card surface
  surfaceAlt:      '#F0F4FF',      // soft blue-tinted surface
  surfaceElevated: '#E8EFFF',      // elevated card (transcript, etc.)
  border:          '#DADCE0',      // subtle grey border

  // ── Brand Blue (primary) ──────────────────────────────────────────────────
  primary:         '#1A73E8',      // Google / Truecaller blue
  primaryDim:      'rgba(26, 115, 232, 0.12)',
  primaryDark:     '#1557B0',
  primaryLight:    '#E8F0FE',      // tinted highlight bg

  // ── Semantic ──────────────────────────────────────────────────────────────
  danger:          '#E53935',      // red  — spam / block
  dangerDim:       'rgba(229, 57, 53, 0.10)',

  success:         '#2E7D32',      // green — safe / accepted
  successDim:      'rgba(46, 125, 50, 0.10)',

  warning:         '#F57F17',      // amber — possible spam
  warningDim:      'rgba(245, 127, 23, 0.12)',

  // ── Text ─────────────────────────────────────────────────────────────────
  textPrimary:     '#0D1117',      // near-black
  textSecondary:   '#5F6368',      // medium grey
  textMuted:       '#9AA0A6',      // faint grey

  // ── Category colours (badges) ────────────────────────────────────────────
  scam:        '#E53935',
  promotional: '#F57F17',
  delivery:    '#2E7D32',
  personal:    '#1A73E8',
  emergency:   '#C62828',
  banking:     '#1565C0',
  business:    '#0277BD',
  unknown:     '#9AA0A6',
} as const;

export const getCategoryColor = (category: string): string => {
  const map: Record<string, string> = {
    scam:        Colors.scam,
    promotional: Colors.promotional,
    delivery:    Colors.delivery,
    personal:    Colors.personal,
    emergency:   Colors.emergency,
    banking:     Colors.banking,
    business:    Colors.business,
    unknown:     Colors.unknown,
  };
  return map[category] ?? Colors.unknown;
};

export const getActionColor = (action: string): string => {
  const map: Record<string, string> = {
    blocked:       Colors.danger,
    forwarded:     Colors.success,
    user_accepted: Colors.success,
    user_rejected: Colors.danger,
    timeout:       Colors.unknown,
  };
  return map[action] ?? Colors.unknown;
};
