import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeModules } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AppIcon } from '../components/AppIcon';
import { CategoryBadge } from '../components/CategoryBadge';
import { Colors } from '../theme/colors';

const { VoiceSettingsModule, IntentClassifierModule } = NativeModules;

interface Turn {
  id: string;
  role: 'agent' | 'caller';
  text: string;
}

export const VoiceAgentScreen: React.FC = () => {
  const navigation = useNavigation();
  const [greeting, setGreeting] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [callerInput, setCallerInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [classifying, setClassifying] = useState(false);
  const [lastCategory, setLastCategory] = useState<string | null>(null);
  const [lastConfidence, setLastConfidence] = useState(0);

  useEffect(() => {
    VoiceSettingsModule?.getAgentScripts?.()
      .then((s: { greeting: string; followUp: string }) => {
        setGreeting(s.greeting);
        setFollowUp(s.followUp);
        setTurns([{ id: '0', role: 'agent', text: s.greeting }]);
      })
      .catch(() => {});
    IntentClassifierModule?.loadModel?.().catch(() => {});
  }, []);

  const speak = useCallback(async (text: string) => {
    setSpeaking(true);
    try {
      await VoiceSettingsModule?.speakText?.(text);
    } catch {
      /* ignore */
    } finally {
      setSpeaking(false);
    }
  }, []);

  const stopSpeaking = () => {
    VoiceSettingsModule?.stopSpeaking?.().catch(() => {});
    setSpeaking(false);
  };

  const playGreeting = async () => {
    await speak(greeting);
  };

  const playFollowUp = async () => {
    await speak(followUp);
    setTurns((prev) => [...prev, { id: `${Date.now()}-f`, role: 'agent', text: followUp }]);
  };

  const submitCallerReply = async () => {
    const text = callerInput.trim();
    if (!text) return;
    setCallerInput('');
    setTurns((prev) => [...prev, { id: `${Date.now()}-c`, role: 'caller', text }]);
    setClassifying(true);
    try {
      const response = await fetch('http://10.0.2.2:8000/classify/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          call_id: `demo-${Date.now()}`,
          transcript: text,
          caller_number: "demo",
          turn_count: turns.length,
        }),
      });
      
      if (response.ok) {
        const result = await response.json();
        setLastCategory(result.category);
        setLastConfidence(result.confidence ?? 0);
        
        if (result.suggested_response) {
          await speak(result.suggested_response);
          setTurns((prev) => [...prev, { id: `${Date.now()}-f`, role: 'agent', text: result.suggested_response }]);
          return;
        }
      }
      await playFollowUp();
    } catch {
      setLastCategory('unknown');
      await playFollowUp();
    } finally {
      setClassifying(false);
    }
  };

  const resetSession = async () => {
    stopSpeaking();
    const scripts = await VoiceSettingsModule?.getAgentScripts?.().catch(() => null);
    const g = scripts?.greeting ?? greeting;
    setTurns([{ id: '0', role: 'agent', text: g }]);
    setLastCategory(null);
    setLastConfidence(0);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.background} />
      <ScrollView contentContainerStyle={styles.content}>
        <TouchableOpacity style={styles.backRow} onPress={() => navigation.goBack()}>
          <AppIcon name="arrow-back" size={24} color={Colors.textPrimary} />
          <Text style={styles.backText}>Settings</Text>
        </TouchableOpacity>
        <Text style={styles.title}>AI Agent Voice Lab</Text>
        <Text style={styles.subtitle}>
          Hear how the screening agent speaks and simulate a live caller response.
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>AGENT GREETING</Text>
          <Text style={styles.scriptText}>{greeting || 'Loading…'}</Text>
          <View style={styles.btnRow}>
            <TouchableOpacity
              style={[styles.primaryBtn, speaking && styles.disabled]}
              onPress={playGreeting}
              disabled={speaking}>
              <AppIcon name="volume-up" size={18} color="#000" />
              <Text style={styles.primaryBtnText}>Play greeting</Text>
            </TouchableOpacity>
            {speaking && (
              <TouchableOpacity style={styles.secondaryBtn} onPress={stopSpeaking}>
                <AppIcon name="stop" size={18} color={Colors.primary} />
                <Text style={styles.secondaryBtnText}>Stop</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>SIMULATE CALLER (TYPE & CLASSIFY)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. I am calling about your bank KYC…"
            placeholderTextColor={Colors.textMuted}
            value={callerInput}
            onChangeText={setCallerInput}
            multiline
          />
          <TouchableOpacity
            style={[styles.primaryBtn, (classifying || !callerInput.trim()) && styles.disabled]}
            onPress={submitCallerReply}
            disabled={classifying || !callerInput.trim()}>
            {classifying ? (
              <ActivityIndicator color="#000" size="small" />
            ) : (
              <>
                <AppIcon name="psychology" size={18} color="#000" />
                <Text style={styles.primaryBtnText}>Send & hear agent reply</Text>
              </>
            )}
          </TouchableOpacity>
          {lastCategory && (
            <View style={styles.resultRow}>
              <CategoryBadge category={lastCategory} />
              <Text style={styles.confText}>{Math.round(lastConfidence * 100)}% confidence</Text>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.transcriptHeader}>
            <Text style={styles.cardLabel}>LIVE TRANSCRIPT</Text>
            <TouchableOpacity onPress={resetSession}>
              <AppIcon name="refresh" size={20} color={Colors.primary} />
            </TouchableOpacity>
          </View>
          {turns.map((t) => (
            <View
              key={t.id}
              style={[
                styles.bubble,
                t.role === 'agent' ? styles.agentBubble : styles.callerBubble,
              ]}>
              <View style={styles.bubbleMeta}>
                <AppIcon
                  name={t.role === 'agent' ? 'smart-toy' : 'person'}
                  size={14}
                  color={t.role === 'agent' ? Colors.primary : Colors.textSecondary}
                />
                <Text style={styles.bubbleRole}>
                  {t.role === 'agent' ? 'Spamify Agent' : 'Caller'}
                </Text>
              </View>
              <Text style={styles.bubbleText}>{t.text}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 20, paddingBottom: 40 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 16 },
  backText: { fontSize: 15, color: Colors.textSecondary },
  title: { fontSize: 22, fontWeight: '700', color: Colors.textPrimary, marginBottom: 6 },
  subtitle: { fontSize: 14, color: Colors.textSecondary, marginBottom: 20, lineHeight: 20 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardLabel: {
    fontSize: 11,
    color: Colors.textMuted,
    letterSpacing: 0.8,
    marginBottom: 10,
    fontWeight: '700',
  },
  scriptText: { fontSize: 15, color: Colors.textPrimary, lineHeight: 22, marginBottom: 14 },
  btnRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: '#000' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  secondaryBtnText: { fontSize: 14, fontWeight: '600', color: Colors.primary },
  disabled: { opacity: 0.5 },
  input: {
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    color: Colors.textPrimary,
    fontSize: 15,
    minHeight: 80,
    textAlignVertical: 'top',
    marginBottom: 12,
  },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  confText: { fontSize: 12, color: Colors.textSecondary },
  transcriptHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  bubble: { borderRadius: 12, padding: 12, marginBottom: 10 },
  agentBubble: { backgroundColor: `${Colors.primary}12`, borderWidth: 1, borderColor: `${Colors.primary}33` },
  callerBubble: { backgroundColor: Colors.surfaceAlt, borderWidth: 1, borderColor: Colors.border },
  bubbleMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  bubbleRole: { fontSize: 11, fontWeight: '700', color: Colors.textMuted, textTransform: 'uppercase' },
  bubbleText: { fontSize: 14, color: Colors.textPrimary, lineHeight: 20 },
});
