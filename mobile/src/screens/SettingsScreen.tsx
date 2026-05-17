import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Switch,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  StatusBar,
  NativeModules,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from '../store';
import { usersApi, authApi } from '../services/api';
import { Colors } from '../theme/colors';
import { useSimInfo } from '../hooks/useSimInfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList, TabParamList } from '../navigation/AppNavigator';
import { AppIcon } from '../components/AppIcon';

const { VoiceSettingsModule } = NativeModules;

type SettingsNav = CompositeNavigationProp<
  BottomTabNavigationProp<TabParamList, 'Settings'>,
  NativeStackNavigationProp<RootStackParamList>
>;

type VoiceGender   = 'MALE' | 'FEMALE';
type VoiceLanguage = 'ENGLISH' | 'HINDI';
type VoiceStyle    = 'PROFESSIONAL' | 'FRIENDLY';

type Sensitivity = 'low' | 'medium' | 'high';

interface SettingRowProps {
  label: string;
  value: boolean;
  onToggle: (v: boolean) => void;
}

const SettingToggle: React.FC<SettingRowProps> = ({ label, value, onToggle }) => (
  <View style={styles.settingRow}>
    <Text style={styles.settingLabel}>{label}</Text>
    <Switch
      value={value}
      onValueChange={onToggle}
      thumbColor={value ? Colors.primary : Colors.textMuted}
      trackColor={{ false: Colors.border, true: `${Colors.primary}55` }}
    />
  </View>
);

export const SettingsScreen: React.FC = () => {
  const navigation = useNavigation<SettingsNav>();
  const { user, setUser, clearUser } = useStore();
  const [saving, setSaving] = useState(false);
  const simInfo = useSimInfo();
  const [voiceGender,   setVoiceGender]   = useState<VoiceGender>('FEMALE');
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>('ENGLISH');
  const [voiceStyle,    setVoiceStyle]    = useState<VoiceStyle>('PROFESSIONAL');
  const [voiceSaving,   setVoiceSaving]   = useState(false);

  useEffect(() => {
    VoiceSettingsModule?.getVoiceProfile().then((profile: { gender: VoiceGender; language: VoiceLanguage; style: VoiceStyle }) => {
      setVoiceGender(profile.gender);
      setVoiceLanguage(profile.language);
      setVoiceStyle(profile.style);
    }).catch(() => {});
  }, []);

  const saveVoiceProfile = async (g: VoiceGender, l: VoiceLanguage, s: VoiceStyle) => {
    setVoiceSaving(true);
    try {
      await VoiceSettingsModule?.setVoiceProfile({ gender: g, language: l, style: s });
    } finally {
      setVoiceSaving(false);
    }
  };

  const previewGreeting = () =>
    VoiceSettingsModule?.previewGreeting().catch(() => {});

  const updateSetting = async (patch: Parameters<typeof usersApi.updateMe>[0]) => {
    setSaving(true);
    try {
      const res = await usersApi.updateMe(patch);
      setUser({
        sensitivity: res.data.sensitivity,
        cloudAiOn: res.data.cloud_ai_on,
        localOnly: res.data.local_only,
      });
    } catch {}
    setSaving(false);
  };

  const handleSensitivity = (s: Sensitivity) => {
    setUser({ sensitivity: s });
    updateSetting({ sensitivity: s });
  };

  const handleLogout = () => {
    Alert.alert('Logout', 'Are you sure you want to logout?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Logout',
        style: 'destructive',
        onPress: async () => {
          await authApi.logout().catch(() => {});
          await AsyncStorage.multiRemove(['access_token', 'refresh_token']);
          clearUser();
        },
      },
    ]);
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account',
      'This will permanently delete all your data. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Everything',
          style: 'destructive',
          onPress: async () => {
            await usersApi.deleteMe();
            await AsyncStorage.multiRemove(['access_token', 'refresh_token']);
            clearUser();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.background} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Settings</Text>

        <Text style={styles.sectionLabel}>AI PROTECTION</Text>
        <View style={styles.card}>
          <SettingToggle
            label="Auto-answer unknown"
            value={user.cloudAiOn}
            onToggle={(v) => { setUser({ cloudAiOn: v }); updateSetting({ cloud_ai_on: v }); }}
          />
          <View style={styles.divider} />
          <SettingToggle
            label="Cloud AI escalation"
            value={user.cloudAiOn}
            onToggle={(v) => { setUser({ cloudAiOn: v }); updateSetting({ cloud_ai_on: v }); }}
          />
          <View style={styles.divider} />
          <View style={styles.settingRow}>
            <Text style={styles.settingLabel}>Sensitivity</Text>
            <View style={styles.segmented}>
              {(['low', 'medium', 'high'] as Sensitivity[]).map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.segment, user.sensitivity === s && styles.segmentActive]}
                  onPress={() => handleSensitivity(s)}>
                  <Text style={[styles.segmentText, user.sensitivity === s && styles.segmentTextActive]}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>

        <Text style={styles.sectionLabel}>VOICE PERSONALIZATION</Text>
        <View style={styles.card}>
          <View style={styles.settingRow}>
            <Text style={styles.settingLabel}>Gender</Text>
            <View style={styles.segmented}>
              {(['FEMALE', 'MALE'] as VoiceGender[]).map((g) => (
                <TouchableOpacity
                  key={g}
                  style={[styles.segment, voiceGender === g && styles.segmentActive]}
                  onPress={() => { setVoiceGender(g); saveVoiceProfile(g, voiceLanguage, voiceStyle); }}>
                  <Text style={[styles.segmentText, voiceGender === g && styles.segmentTextActive]}>
                    {g === 'FEMALE' ? 'Female' : 'Male'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.settingRow}>
            <Text style={styles.settingLabel}>Language</Text>
            <View style={styles.segmented}>
              {(['ENGLISH', 'HINDI'] as VoiceLanguage[]).map((l) => (
                <TouchableOpacity
                  key={l}
                  style={[styles.segment, voiceLanguage === l && styles.segmentActive]}
                  onPress={() => { setVoiceLanguage(l); saveVoiceProfile(voiceGender, l, voiceStyle); }}>
                  <Text style={[styles.segmentText, voiceLanguage === l && styles.segmentTextActive]}>
                    {l === 'ENGLISH' ? 'English' : 'Hindi'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.settingRow}>
            <Text style={styles.settingLabel}>Style</Text>
            <View style={styles.segmented}>
              {(['PROFESSIONAL', 'FRIENDLY'] as VoiceStyle[]).map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.segment, voiceStyle === s && styles.segmentActive]}
                  onPress={() => { setVoiceStyle(s); saveVoiceProfile(voiceGender, voiceLanguage, s); }}>
                  <Text style={[styles.segmentText, voiceStyle === s && styles.segmentTextActive]}>
                    {s === 'PROFESSIONAL' ? 'Professional' : 'Friendly'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={styles.divider} />
          <TouchableOpacity style={styles.linkRow} onPress={previewGreeting} disabled={voiceSaving}>
            <Text style={styles.settingLabel}>Preview greeting</Text>
            <AppIcon name="play-arrow" size={22} color={Colors.primary} />
          </TouchableOpacity>
          <View style={styles.divider} />
          <TouchableOpacity
            style={styles.linkRow}
            onPress={() => navigation.navigate('VoiceAgent')}>
            <View>
              <Text style={styles.settingLabel}>AI agent voice lab</Text>
              <Text style={styles.linkHint}>Test speech & live responses</Text>
            </View>
            <AppIcon name="chevron-right" size={24} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>

        {!simInfo.loading && simInfo.slots.length > 0 && (
          <>
            <Text style={styles.sectionLabel}>SIM CARDS</Text>
            <View style={styles.card}>
              {simInfo.slots.map((slot, idx) => (
                <View key={slot.subscriptionId}>
                  {idx > 0 && <View style={styles.divider} />}
                  <View style={styles.linkRow}>
                    <Text style={styles.settingLabel}>
                      SIM {slot.slotIndex + 1}{slot.isEsim ? ' (eSIM)' : ''}
                    </Text>
                    <Text style={styles.linkValue}>{slot.carrierName}</Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}

        <Text style={styles.sectionLabel}>PRIVACY</Text>
        <View style={styles.card}>
          <SettingToggle
            label="Local-only mode"
            value={user.localOnly}
            onToggle={(v) => { setUser({ localOnly: v }); updateSetting({ local_only: v }); }}
          />
          <View style={styles.divider} />
          <TouchableOpacity style={styles.linkRow}>
            <Text style={styles.settingLabel}>Delete transcripts after</Text>
            <Text style={styles.linkValue}>7 days ›</Text>
          </TouchableOpacity>
          <View style={styles.divider} />
          <TouchableOpacity style={styles.linkRow}>
            <Text style={styles.settingLabel}>Export my data</Text>
            <Text style={styles.linkArrow}>›</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.sectionLabel}>NOTIFICATIONS</Text>
        <View style={styles.card}>
          <SettingToggle
            label="Important call alert"
            value={true}
            onToggle={() => {}}
          />
          <View style={styles.divider} />
          <SettingToggle
            label="Spam summary daily"
            value={true}
            onToggle={() => {}}
          />
        </View>

        <Text style={styles.sectionLabel}>ACCOUNT</Text>
        <View style={styles.card}>
          <View style={styles.planRow}>
            <View>
              <Text style={styles.settingLabel}>Plan</Text>
              <Text style={styles.planValue}>
                {user.plan === 'premium' ? 'Premium' : 'Free'}
              </Text>
            </View>
            {user.plan === 'free' && (
              <TouchableOpacity style={styles.upgradeBtn}>
                <Text style={styles.upgradeBtnText}>Upgrade →</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={styles.divider} />
          <TouchableOpacity style={styles.linkRow} onPress={handleLogout}>
            <Text style={[styles.settingLabel, { color: Colors.warning }]}>Logout</Text>
          </TouchableOpacity>
          <View style={styles.divider} />
          <TouchableOpacity style={styles.linkRow} onPress={handleDeleteAccount}>
            <Text style={[styles.settingLabel, { color: Colors.danger }]}>Delete Account</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.version}>Spamify AI v1.0.0 · {saving ? 'Saving...' : 'All changes saved'}</Text>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scroll: { padding: 20, paddingBottom: 60 },
  title: { fontSize: 22, fontWeight: '700', color: Colors.textPrimary, marginBottom: 24 },
  sectionLabel: {
    fontSize: 11,
    color: Colors.textMuted,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 8,
    marginTop: 20,
    marginLeft: 4,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  divider: { height: 1, backgroundColor: Colors.border },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  settingLabel: { fontSize: 15, color: Colors.textPrimary },
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  linkValue: { fontSize: 14, color: Colors.textSecondary },
  linkArrow: { fontSize: 18, color: Colors.textMuted },
  linkHint: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  segmented: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    overflow: 'hidden',
  },
  segment: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: Colors.surface,
  },
  segmentActive: {
    backgroundColor: `${Colors.primary}22`,
  },
  segmentText: { fontSize: 12, color: Colors.textSecondary, fontWeight: '500' },
  segmentTextActive: { color: Colors.primary, fontWeight: '700' },
  planRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  planValue: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  upgradeBtn: {
    backgroundColor: `${Colors.primary}22`,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  upgradeBtnText: { fontSize: 13, color: Colors.primary, fontWeight: '700' },
  version: { fontSize: 11, color: Colors.textMuted, textAlign: 'center', marginTop: 32 },
});
