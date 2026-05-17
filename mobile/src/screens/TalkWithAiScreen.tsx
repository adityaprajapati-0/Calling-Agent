import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  StatusBar,
  Animated,
  Easing,
  NativeModules,
  NativeEventEmitter,
  ScrollView,
  Platform,
  Dimensions,
  ToastAndroid,
  PermissionsAndroid,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { AppIcon } from '../components/AppIcon';
import { Colors } from '../theme/colors';
import { aiChatSocket } from '../services/aiChatSocket';

// ─── Native bridges ──────────────────────────────────────────────────────────
const { AndroidSTTModule, TTSModule, VoiceSettingsModule } = NativeModules;
const sttEmitter = AndroidSTTModule
  ? new NativeEventEmitter(AndroidSTTModule)
  : null;

// ─── Types ────────────────────────────────────────────────────────────────────
type Turn = { role: 'user' | 'ai'; text: string };

type Phase =
  | 'idle'       // waiting — big mic shows
  | 'listening'  // STT open, capturing
  | 'thinking'   // waiting for AI reply
  | 'speaking';  // TTS playing AI reply

// ─── Animated waveform bars ───────────────────────────────────────────────────
const BAR_COUNT = 9;

const Waveform: React.FC<{ phase: Phase }> = ({ phase }) => {
  const bars = useRef(
    Array.from({ length: BAR_COUNT }, () => new Animated.Value(0.15))
  ).current;

  useEffect(() => {
    const active = phase === 'listening' || phase === 'speaking';
    if (!active) {
      bars.forEach((b) =>
        Animated.spring(b, { toValue: 0.15, useNativeDriver: true }).start()
      );
      return;
    }

    const anims = bars.map((bar, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 60),
          Animated.timing(bar, {
            toValue: 0.5 + Math.random() * 0.5,
            duration: 220 + i * 20,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(bar, {
            toValue: 0.1 + Math.random() * 0.2,
            duration: 220 + i * 20,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      )
    );
    Animated.parallel(anims).start();
    return () => anims.forEach((a) => a.stop());
  }, [phase]);

  const barColor =
    phase === 'listening' ? '#E53935' :
    phase === 'speaking'  ? Colors.primary :
    Colors.border;

  return (
    <View style={waveStyles.row}>
      {bars.map((b, i) => (
        <Animated.View
          key={i}
          style={[waveStyles.bar, { backgroundColor: barColor, transform: [{ scaleY: b }] }]}
        />
      ))}
    </View>
  );
};

const waveStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 64 },
  bar: { width: 5, height: 56, borderRadius: 3 },
});

// ─── Pulsing ring behind mic button ──────────────────────────────────────────
const PulsingRing: React.FC<{ color: string; active: boolean }> = ({ color, active }) => {
  const scale   = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) {
      opacity.setValue(0);
      scale.setValue(1);
      return;
    }
    opacity.setValue(0.35);
    const anim = Animated.loop(
      Animated.parallel([
        Animated.timing(scale,   { toValue: 1.7, duration: 900, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0,   duration: 900, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
      opacity.setValue(0);
      scale.setValue(1);
    };
  }, [active]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[S.pulseRing, { backgroundColor: color, transform: [{ scale }], opacity }]}
    />
  );
};

// ─── Screen ───────────────────────────────────────────────────────────────────
export const TalkWithAiScreen: React.FC = () => {
  const navigation  = useNavigation();
  const [phase, setPhase]           = useState<Phase>('idle');
  const [partial, setPartial]       = useState('');    // live STT words
  const [turns, setTurns]           = useState<Turn[]>([]);
  const [wsReady, setWsReady]       = useState(false);
  const [started, setStarted]       = useState(false); // user pressed Start
  const [isTextMode, setIsTextMode] = useState(false); // manual text chat fallback
  const [inputText, setInputText]   = useState('');
  const isMounted   = useRef(true);
  const scrollRef   = useRef<ScrollView>(null);
  const phaseRef    = useRef<Phase>('idle');
  const startedRef  = useRef(false);
  const interruptRef = useRef(false);
  const isTextModeRef = useRef(false);
  const silenceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const consecutiveErrorsRef = useRef(0);

  const setIsTextModeSync = (val: boolean) => {
    isTextModeRef.current = val;
    setIsTextMode(val);
  };

  const setPhaseSync = (p: Phase) => { phaseRef.current = p; setPhase(p); };

  const setStartedSync = (val: boolean) => {
    startedRef.current = val;
    setStarted(val);
  };

  // ── WebSocket ─────────────────────────────────────────────────────────────
  useEffect(() => {
    aiChatSocket.connect();
    const offOpen  = aiChatSocket.onOpen(() => setWsReady(true));
    const offClose = aiChatSocket.onClose(() => setWsReady(false));
    const offMsg   = aiChatSocket.onMessage((msg) => {
      // ONLY process responses if the conversational session is actually active
      if (msg.type === 'reply' && startedRef.current) {
        const text = msg.text;
        setTurns((p) => [...p, { role: 'ai', text }]);
        speakAndThenListen(text);
      }
    });
    return () => { isMounted.current = false; offOpen(); offClose(); offMsg(); aiChatSocket.disconnect(); };
  }, []);

  // ── Start STT ─────────────────────────────────────────────────────────────
  const startListening = useCallback(async () => {
    if (!isMounted.current) return;
    setPartial('');
    setPhaseSync('listening');
    try {
      await AndroidSTTModule.startListening();
    } catch (e) {
      console.warn('[STT] startListening error:', e);
      if (isMounted.current) setPhaseSync('idle');
    }
  }, []);

  // ── Speak AI reply, then auto-resume listening ────────────────────────────
  const speakAndThenListen = useCallback(async (text: string) => {
    if (!isMounted.current) return;
    
    interruptRef.current = false;
    setPhaseSync('speaking');

    try {
      if (!isTextModeRef.current) {
        // Start background raw VAD noise detection inside AndroidSTTModule
        await AndroidSTTModule.startNoiseDetection().catch(() => {});
      }
      
      // Speak the text. This blocks until the TTS engine completes or is stopped.
      await TTSModule.speak(text);
    } catch (err) {
      console.warn('[TTS] speak error:', err);
    } finally {
      if (!isTextModeRef.current) {
        // Always stop raw VAD noise detection once TTS completes
        await AndroidSTTModule.stopNoiseDetection().catch(() => {});

        // Transition to listening if we are still active
        if (isMounted.current && (phaseRef.current === 'speaking' || phaseRef.current === 'thinking')) {
          startListening();
        }
      } else {
        if (isMounted.current) {
          setPhaseSync('idle');
        }
      }
    }
  }, [startListening]);

  // ── Stop everything ───────────────────────────────────────────────────────
  const stopAll = useCallback(() => {
    interruptRef.current = true;
    consecutiveErrorsRef.current = 0;
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    AndroidSTTModule?.stopNoiseDetection().catch(() => {});
    AndroidSTTModule?.stopListening().catch(() => {});
    TTSModule?.stop().catch(() => {});
    setPhaseSync('idle');
    setPartial('');
    setStartedSync(false);
  }, []);

  // ── Interrupt speaking ────────────────────────────────────────────────────
  const onInterrupt = useCallback(async () => {
    if (phaseRef.current !== 'speaking') return;
    console.log('[Interrupt] VAD interrupted AI speech. Switching to listening...');
    
    // Stop raw VAD and current TTS playback immediately
    await AndroidSTTModule?.stopNoiseDetection().catch(() => {});
    await TTSModule?.stop().catch(() => {});
  }, []);

  // ── Send Manual Text Message ──────────────────────────────────────────────
  const onSendText = useCallback(() => {
    const text = inputText.trim();
    if (!text) return;

    setInputText('');

    // Ensure session is started visually
    if (!startedRef.current) {
      setStartedSync(true);
    }

    // Stop any active TTS before responding to new user query
    TTSModule?.stop().catch(() => {});

    // Add message bubble
    setTurns((p) => [...p, { role: 'user', text }]);
    setPhaseSync('thinking');

    // Send to Socket
    if (aiChatSocket.isOpen) {
      aiChatSocket.send(text);
    } else {
      ToastAndroid.show('AI connection lost. Retrying...', ToastAndroid.SHORT);
      aiChatSocket.connect();
      setTimeout(() => aiChatSocket.send(text), 1000);
    }
  }, [inputText]);

  // ── STT events ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!sttEmitter) return;
    const subs = [
      sttEmitter.addListener('onNoiseDetected', () => {
        if (phaseRef.current === 'speaking') {
          console.log('[Interrupt] VAD Noise detected!');
          onInterrupt();
        }
      }),
      sttEmitter.addListener('onSpeechPartial', (e: { text: string }) => {
        const text = e.text || '';
        setPartial(text);

        if (text.trim().length > 0) {
          consecutiveErrorsRef.current = 0;
        }

        // 1. Instantly interrupt if the AI is speaking and user starts talking
        if (phaseRef.current === 'speaking' && text.trim().length > 0) {
           onInterrupt();
        }

        // 2. 2-Second Silence Guard: Restart timer every time user is actively speaking
        if (phaseRef.current === 'listening' && text.trim().length > 0) {
          if (silenceTimerRef.current) {
            clearTimeout(silenceTimerRef.current);
          }
          silenceTimerRef.current = setTimeout(() => {
            console.log('[SilenceGuard] 2 seconds of silence detected. Finalizing input...');
            AndroidSTTModule?.stopListening().catch(() => {});
          }, 2000);
        }
      }),
      sttEmitter.addListener('onSpeechResult', (e: { text: string }) => {
        const text = (e.text || '').trim();
        setPartial('');
        if (silenceTimerRef.current) {
          clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        if (!text || !isMounted.current) {
          // Nothing heard — if we are in listening mode, try to keep listening
          if (isMounted.current && phaseRef.current === 'listening') {
            startListening();
          }
          return;
        }
        consecutiveErrorsRef.current = 0;
        setTurns((p) => [...p, { role: 'user', text }]);
        setPhaseSync('thinking');
        if (aiChatSocket.isOpen) {
          aiChatSocket.send(text);
        } else {
          ToastAndroid.show('AI connection lost. Retrying...', ToastAndroid.SHORT);
          aiChatSocket.connect();
          // Best effort retry after a short delay
          setTimeout(() => aiChatSocket.send(text), 1000);
        }
      }),
      sttEmitter.addListener('onSpeechError', (e: { code: number; message: string }) => {
        console.log('[STT] error:', e.code, e.message);
        if (silenceTimerRef.current) {
          clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        if (!isMounted.current) return;

        consecutiveErrorsRef.current += 1;
        if (consecutiveErrorsRef.current >= 3) {
          ToastAndroid.show('Mic not receiving input. Try Text Mode (keyboard icon in top-right)!', ToastAndroid.LONG);
        }
        
        // Auto-retry capturing speech if in the listening phase (keeps mic open, resilient to transient errors)
        if (phaseRef.current === 'listening') {
          console.log('[STT] Auto-retrying speech capturing in 500ms...');
          setTimeout(() => {
            if (isMounted.current && phaseRef.current === 'listening') {
              startListening();
            }
          }, 500);
        }
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [onInterrupt, startListening]);

  // Auto-scroll
  useEffect(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
  }, [turns]);

  // ── Start / Stop button ───────────────────────────────────────────────────
  const onMainButton = useCallback(async () => {
    if (started) {
      stopAll();
      return;
    }
    
    // Request Microphone Permission
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          {
            title: "Microphone Permission",
            message: "Spamify AI needs access to your microphone to hear you.",
            buttonNeutral: "Ask Me Later",
            buttonNegative: "Cancel",
            buttonPositive: "OK"
          }
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          ToastAndroid.show("Microphone permission denied", ToastAndroid.SHORT);
          return;
        }
      } catch (err) {
        console.warn(err);
      }
    }

    consecutiveErrorsRef.current = 0;
    setStartedSync(true);
    // Greet the user first, then listen
    const greeting = "Hi! I'm your Spamify AI assistant. Tell me about a suspicious call and I'll help you.";
    setTurns([{ role: 'ai', text: greeting }]);
    speakAndThenListen(greeting);
  }, [started, stopAll, speakAndThenListen]);

  // ── UI ────────────────────────────────────────────────────────────────────
  const BTN_COLOR = started ? '#E53935' : Colors.primary;

  const BTN_ICON = started ? 'close' : 'mic';

  const PHASE_LABEL =
    !started                        ? 'Tap to start' :
    !wsReady                        ? 'Connecting…' :
    phase === 'listening'           ? 'Listening…' :
    phase === 'thinking'            ? 'AI thinking…' :
    phase === 'speaking'            ? 'AI speaking…' : 'Ready';

  const PHASE_COLOR =
    phase === 'listening' ? '#E53935' :
    phase === 'speaking'  ? Colors.success :
    phase === 'thinking'  ? Colors.warning :
    Colors.textMuted;

  return (
    <SafeAreaView style={S.safe}>
      <StatusBar barStyle="dark-content" backgroundColor={Colors.surface} />

      {/* Header */}
      <View style={S.header}>
        <TouchableOpacity style={S.backBtn} onPress={() => { stopAll(); navigation.goBack(); }}>
          <AppIcon name="arrow-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View style={S.headerMid}>
          <View style={S.headerAvatar}>
            <AppIcon name="smart-toy" size={20} color={Colors.primary} />
          </View>
          <View>
            <Text style={S.headerTitle}>{isTextMode ? 'Chat with AI' : 'Voice AI'}</Text>
            <View style={S.dot_row}>
              <View style={[S.dot, { backgroundColor: wsReady ? Colors.success : Colors.warning }]} />
              <Text style={[S.dotLabel, { color: wsReady ? Colors.success : Colors.warning }]}>
                {wsReady ? 'Ready' : 'Connecting…'}
              </Text>
            </View>
          </View>
        </View>
        <TouchableOpacity 
          style={[S.clearBtn, { marginRight: 8 }]} 
          onPress={() => {
            const nextMode = !isTextMode;
            setIsTextModeSync(nextMode);
            stopAll();
            ToastAndroid.show(nextMode ? 'Switched to Text Mode' : 'Switched to Voice Mode', ToastAndroid.SHORT);
          }}>
          <AppIcon name={isTextMode ? 'mic' : 'keyboard'} size={20} color={Colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity style={S.clearBtn} onPress={() => setTurns([])}>
          <AppIcon name="delete-outline" size={20} color={Colors.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Conversation */}
      <ScrollView
        ref={scrollRef}
        style={S.scroll}
        contentContainerStyle={[S.scrollContent, turns.length === 0 && S.scrollEmpty]}
        showsVerticalScrollIndicator={false}>

        {turns.length === 0 && (
          <View style={S.empty}>
            <View style={S.emptyAvatar}>
              <AppIcon name="smart-toy" size={44} color={Colors.primary} />
            </View>
            <Text style={S.emptyTitle}>Voice AI Assistant</Text>
            <Text style={S.emptyBody}>
              Press the mic button below.{'\n'}
              Speak freely — I'll answer you in voice.
            </Text>
          </View>
        )}

        {turns.map((t, i) => {
          const isUser = t.role === 'user';
          return (
            <View key={i} style={[S.row, isUser && S.rowUser]}>
              {!isUser && (
                <View style={S.avatarSm}>
                  <AppIcon name="smart-toy" size={13} color={Colors.primary} />
                </View>
              )}
              <View style={[S.bubble, isUser ? S.bubbleUser : S.bubbleAi]}>
                <Text style={[S.bubbleTxt, isUser && S.bubbleTxtUser]}>{t.text}</Text>
              </View>
            </View>
          );
        })}

        {/* Live partial */}
        {phase === 'listening' && partial.length > 0 && (
          <View style={[S.row, S.rowUser]}>
            <View style={[S.bubble, S.bubbleUser, { opacity: 0.65 }]}>
              <Text style={[S.bubbleTxt, S.bubbleTxtUser]}>{partial}…</Text>
            </View>
          </View>
        )}

        {phase === 'thinking' && (
          <View style={S.row}>
            <View style={S.avatarSm}>
              <AppIcon name="smart-toy" size={13} color={Colors.primary} />
            </View>
            <View style={[S.bubble, S.bubbleAi]}>
              <Text style={S.thinkingTxt}>⏳ Thinking…</Text>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Controls */}
      <View style={S.controls}>
        {isTextMode ? (
          <View style={S.chatInputRow}>
            <TextInput
              style={S.textInput}
              placeholder="Type message to AI..."
              placeholderTextColor={Colors.textMuted}
              value={inputText}
              onChangeText={setInputText}
              onSubmitEditing={onSendText}
              returnKeyType="send"
            />
            <TouchableOpacity style={S.sendBtn} onPress={onSendText} activeOpacity={0.85}>
              <AppIcon name="send" size={20} color="#FFF" />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <Waveform phase={phase} />

            <Text style={[S.phaseLabel, { color: PHASE_COLOR }]}>{PHASE_LABEL}</Text>

            <View style={S.btnRow}>
              {/* Main mic button */}
              <View style={S.micOuter}>
                <PulsingRing color={BTN_COLOR} active={phase === 'listening'} />
                <TouchableOpacity
                  style={[S.micBtn, { backgroundColor: BTN_COLOR }]}
                  onPress={onMainButton}
                  activeOpacity={0.85}
                  disabled={phase === 'thinking'}>
                  <AppIcon name={BTN_ICON} size={38} color="#FFF" />
                </TouchableOpacity>
              </View>
            </View>

            <Text style={S.hint}>
              {!started
                ? 'Tap mic to start a voice conversation'
                : phase === 'listening'
                ? 'Speak now — I\'m listening…'
                : phase === 'speaking'
                ? 'Speak over me to interrupt'
                : ''}
            </Text>
          </>
        )}
      </View>
    </SafeAreaView>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const S = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },

  // Header
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: Colors.surface,
    paddingHorizontal: 14, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
    elevation: 4,
  },
  backBtn:    { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  headerMid:  { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  headerTitle:{ fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  dot_row:    { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  dot:        { width: 7, height: 7, borderRadius: 4 },
  dotLabel:   { fontSize: 11, fontWeight: '600' },
  clearBtn:   { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.background },

  // Conversation
  scroll:       { flex: 1 },
  scrollContent:{ padding: 16, paddingBottom: 8 },
  scrollEmpty:  { flexGrow: 1, justifyContent: 'center' },

  empty:       { alignItems: 'center', padding: 32 },
  emptyAvatar: { width: 96, height: 96, borderRadius: 48, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 20, borderWidth: 2, borderColor: Colors.primary },
  emptyTitle:  { fontSize: 22, fontWeight: '800', color: Colors.textPrimary, marginBottom: 10 },
  emptyBody:   { fontSize: 15, color: Colors.textSecondary, textAlign: 'center', lineHeight: 24 },

  row:        { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 12 },
  rowUser:    { flexDirection: 'row-reverse' },
  avatarSm:   { width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  bubble:     { maxWidth: '78%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleAi:   { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderBottomLeftRadius: 4 },
  bubbleUser: { backgroundColor: Colors.primary, borderBottomRightRadius: 4 },
  bubbleTxt:     { fontSize: 15, color: Colors.textPrimary, lineHeight: 22 },
  bubbleTxtUser: { color: '#FFF' },
  thinkingTxt:   { fontSize: 14, color: Colors.textSecondary },

  // Controls
  controls: {
    backgroundColor: Colors.surface,
    borderTopWidth: 1, borderTopColor: Colors.border,
    paddingTop: 20, paddingBottom: Platform.OS === 'ios' ? 36 : 28,
    paddingHorizontal: 24, alignItems: 'center', gap: 12,
    elevation: 10,
    shadowColor: '#000', shadowOffset: { width: 0, height: -3 }, shadowOpacity: 0.07, shadowRadius: 10,
  },
  phaseLabel: { fontSize: 15, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' },

  btnRow:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24 },
  micOuter: { alignItems: 'center', justifyContent: 'center', width: 96, height: 96 },
  pulseRing:{
    position: 'absolute', width: 96, height: 96, borderRadius: 48,
  },
  micBtn: {
    width: 80, height: 80, borderRadius: 40,
    alignItems: 'center', justifyContent: 'center',
    elevation: 8,
    shadowColor: Colors.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 10,
  },

  interruptBtn: {
    alignItems: 'center', gap: 4,
    paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 16, borderWidth: 1.5, borderColor: Colors.primary,
    backgroundColor: Colors.primaryLight,
  },
  interruptTxt: { fontSize: 11, fontWeight: '700', color: Colors.primary },

  stopBtn: {
    alignItems: 'center', gap: 4,
    paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 16, borderWidth: 1.5, borderColor: '#E53935',
    backgroundColor: '#FFEBEE',
  },
  stopTxt: { fontSize: 11, fontWeight: '700', color: '#E53935' },

  hint: { fontSize: 12, color: Colors.textMuted, textAlign: 'center', minHeight: 18 },

  // Chat Fallback Input
  chatInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  textInput: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.background,
    borderWidth: 1.5,
    borderColor: Colors.border,
    paddingHorizontal: 18,
    fontSize: 15,
    color: Colors.textPrimary,
  },
  sendBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
});
