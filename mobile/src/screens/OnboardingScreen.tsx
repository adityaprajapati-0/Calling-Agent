import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Alert,
  PermissionsAndroid, ScrollView, ActivityIndicator,
  NativeModules, NativeEventEmitter, Image,
} from 'react-native';
import { Colors } from '../theme/colors';
import { AppIcon, IconName } from '../components/AppIcon';
import { findFirstIncompleteStep, isStepComplete, type StepId } from '../utils/onboardingSteps';
import { markOnboardingComplete } from '../utils/onboardingStorage';

const { PermissionsModule, VoskModelModule } = NativeModules;

interface Step {
  id: string;
  title: string;
  description: string;
  permission?: string;
  icon: IconName;
  critical: boolean;
}

const STEPS: Step[] = [
  {
    id: 'phone_state',
    title: 'Phone & Call Log',
    description: 'Required to detect incoming calls and identify unknown numbers.',
    permission: PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
    icon: 'phone',
    critical: true,
  },
  {
    id: 'contacts',
    title: 'Contacts',
    description: 'Lets AI skip screening for people already in your contacts.',
    permission: PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
    icon: 'contacts',
    critical: false,
  },
  {
    id: 'microphone',
    title: 'Microphone',
    description: 'Required to capture caller audio for AI speech recognition.',
    permission: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    icon: 'mic',
    critical: true,
  },
  {
    id: 'notifications',
    title: 'Notifications',
    description: 'Alerts you when an important or unknown call is screened.',
    icon: 'notifications',
    critical: false,
  },
  {
    id: 'call_screening',
    title: 'Call Screening Role',
    description: 'The key system permission. Allows the app to intercept calls before they ring.',
    icon: 'shield',
    critical: true,
  },
  {
    id: 'ai_model',
    title: 'Download AI Model',
    description: 'Downloads the offline speech recognition model (~40 MB). Only needed once. No API key required.',
    icon: 'psychology',
    critical: true,
  },
];

interface Props {
  onComplete: () => void;
}

export const OnboardingScreen: React.FC<Props> = ({ onComplete }) => {
  const [hydrated, setHydrated] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [grantedSteps, setGrantedSteps] = useState<Set<string>>(new Set());
  const [modelPct, setModelPct] = useState(0);
  const [modelState, setModelState] = useState<'idle' | 'downloading' | 'extracting' | 'ready' | 'error'>('idle');
  const emitterRef = useRef<ReturnType<typeof NativeEventEmitter.prototype.addListener> | null>(null);
  const advanceRef = useRef<() => void>(() => {});

  const step = STEPS[Math.min(currentStep, STEPS.length - 1)];

  const advance = useCallback(() => {
    setCurrentStep((p) => {
      if (p < STEPS.length - 1) {
        return p + 1;
      }
      setTimeout(() => onComplete(), 0);
      return p;
    });
  }, [onComplete]);

  advanceRef.current = advance;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stepIds = STEPS.map((s) => s.id) as StepId[];
      const completed = new Set<string>();
      for (const id of stepIds) {
        if (await isStepComplete(id)) completed.add(id);
      }
      const firstIncomplete = await findFirstIncompleteStep(stepIds);
      if (cancelled) return;

      if (firstIncomplete >= STEPS.length) {
        await markOnboardingComplete();
        onComplete();
        return;
      }

      setGrantedSteps(completed);
      setCurrentStep(firstIncomplete);
      if (stepIds[firstIncomplete] === 'ai_model' && (await VoskModelModule?.isReady?.())) {
        setModelState('ready');
      }
      setHydrated(true);
    })();
    return () => { cancelled = true; };
  }, [onComplete]);

  useEffect(() => {
    if (!NativeModules.VoskModelModule) return;
    const emitter = new NativeEventEmitter(NativeModules.VoskModelModule);
    const sub = emitter.addListener('onVoskModelProgress', (e: { state: string; pct?: number }) => {
      if (e.state === 'downloading') { setModelState('downloading'); setModelPct(e.pct ?? 0); }
      else if (e.state === 'extracting') setModelState('extracting');
      else if (e.state === 'ready') { setModelState('ready'); setLoading(false); advanceRef.current(); }
      else if (e.state === 'error') { setModelState('error'); setLoading(false); }
    });
    return () => sub.remove();
  }, []);

  const handleGrant = useCallback(async () => {
    setLoading(true);
    try {
      if (grantedSteps.has(step.id) || (step.id === 'ai_model' && modelState === 'ready')) {
        advance();
        return;
      }

      if (step.id === 'notifications') {
        const already = await PermissionsModule?.isNotificationPermissionGranted?.();
        if (already) {
          setGrantedSteps((prev) => new Set([...prev, step.id]));
          advance();
          return;
        }
        if (PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
          const result = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS as 'android.permission.POST_NOTIFICATIONS'
          );
          if (result === PermissionsAndroid.RESULTS.GRANTED) {
            setGrantedSteps((prev) => new Set([...prev, step.id]));
          }
        }
        advance();
        return;
      }

      if (step.id === 'ai_model') {
        if (await VoskModelModule?.isReady?.()) {
          setModelState('ready');
          advance();
          return;
        }
        setModelState('downloading');
        setModelPct(0);
        VoskModelModule?.startDownload();
        return;
      }

      if (step.id === 'phone_state') {
        const results = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
          PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
        ]);
        const granted =
          results[PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE] ===
            PermissionsAndroid.RESULTS.GRANTED &&
          results[PermissionsAndroid.PERMISSIONS.READ_CALL_LOG] ===
            PermissionsAndroid.RESULTS.GRANTED;
        if (granted) {
          setGrantedSteps((prev) => new Set([...prev, step.id]));
        } else {
          Alert.alert(
            'Permission needed',
            'Phone and call log access is required for AI call screening.',
            [{ text: 'OK' }],
          );
        }
        advance();
        return;
      }

      if (step.id === 'call_screening') {
        const hasRole = await PermissionsModule?.isCallScreeningRole?.();
        if (hasRole) {
          setGrantedSteps((prev) => new Set([...prev, step.id]));
          advance();
          return;
        }
        await PermissionsModule?.requestCallScreeningRole();
        setGrantedSteps((prev) => new Set([...prev, step.id]));
        advance();
        return;
      }

      if (step.permission) {
        const result = await PermissionsAndroid.request(step.permission as 'android.permission.RECORD_AUDIO', {
          title: step.title,
          message: step.description,
          buttonPositive: 'Allow',
          buttonNegative: 'Skip',
        });

        if (result === PermissionsAndroid.RESULTS.GRANTED) {
          setGrantedSteps((prev) => new Set([...prev, step.id]));
        } else if (step.critical) {
          Alert.alert(
            'Permission needed',
            `${step.title} is required for AI call screening. You can grant it in Settings.`,
            [{ text: 'OK' }]
          );
        }
      }

      advance();
    } finally {
      setLoading(false);
    }
  }, [step, advance, grantedSteps, modelState]);

  const progress = ((Math.min(currentStep, STEPS.length - 1) + 1) / STEPS.length) * 100;
  const stepDone = grantedSteps.has(step.id) || modelState === 'ready';

  if (!hydrated) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Image source={require('../assets/logo.png')} style={styles.logo} />
        <Text style={styles.appName}>Spamify AI</Text>
        <Text style={styles.subtitle}>Setup required</Text>

        <View style={styles.progressBar}>
          <View style={[styles.progressFill, { width: `${progress}%` }]} />
        </View>
        <Text style={styles.progressText}>{currentStep + 1} of {STEPS.length}</Text>

        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <AppIcon name={step.icon} size={48} color={Colors.primary} />
          </View>
          <Text style={styles.stepTitle}>{step.title}</Text>
          <Text style={styles.stepDesc}>{step.description}</Text>
          {step.critical && (
            <View style={styles.criticalBadge}>
              <Text style={styles.criticalText}>Required</Text>
            </View>
          )}
          {step.id === 'ai_model' && modelState !== 'idle' && (
            <View style={styles.modelProgress}>
              <View style={styles.modelTrack}>
                <View style={[
                  styles.modelFill,
                  { width: `${modelState === 'extracting' ? 100 : modelPct}%` as any },
                  modelState === 'error' && styles.modelFillError,
                ]} />
              </View>
              <Text style={styles.modelLabel}>
                {modelState === 'downloading' ? `Downloading… ${modelPct}%`
                  : modelState === 'extracting' ? 'Extracting…'
                  : modelState === 'ready'      ? '✓ Ready'
                  : 'Download failed — tap to retry'}
              </Text>
            </View>
          )}
        </View>

        <TouchableOpacity
          style={[styles.grantButton, loading && styles.disabled]}
          onPress={handleGrant}
          disabled={loading}>
          {loading
            ? <ActivityIndicator color="#000" size="small" />
            : <Text style={styles.grantText}>
                {step.id === 'call_screening'
                  ? stepDone ? 'Continue' : 'Open System Dialog'
                  : step.id === 'ai_model'
                  ? modelState === 'error' ? 'Retry Download'
                  : modelState === 'ready' ? 'Continue'
                  : 'Download Model'
                  : stepDone ? 'Continue' : 'Allow Permission'}
              </Text>}
        </TouchableOpacity>

        {!step.critical && (
          <TouchableOpacity style={styles.skipButton} onPress={advance}>
            <Text style={styles.skipText}>Skip for now</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container:    { flex: 1, backgroundColor: Colors.background },
  centered:     { alignItems: 'center', justifyContent: 'center' },
  content:      { flexGrow: 1, padding: 24, alignItems: 'center', justifyContent: 'center' },
  logo:         { width: 88, height: 88, borderRadius: 20, marginBottom: 12 },
  appName:      { fontSize: 32, fontWeight: '800', color: Colors.primary, marginBottom: 4 },
  subtitle:     { fontSize: 16, color: Colors.textSecondary, marginBottom: 32 },
  progressBar:  { width: '100%', height: 4, backgroundColor: Colors.border, borderRadius: 2, marginBottom: 8 },
  progressFill: { height: 4, backgroundColor: Colors.primary, borderRadius: 2 },
  progressText: { fontSize: 12, color: Colors.textMuted, marginBottom: 32 },
  card: {
    width: '100%',
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  iconWrap:     { marginBottom: 16 },
  stepTitle:    { fontSize: 22, fontWeight: '700', color: Colors.textPrimary, marginBottom: 12, textAlign: 'center' },
  stepDesc:     { fontSize: 15, color: Colors.textSecondary, textAlign: 'center', lineHeight: 22 },
  criticalBadge: {
    marginTop: 16,
    backgroundColor: Colors.dangerDim,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.danger,
  },
  criticalText:   { fontSize: 12, color: Colors.danger, fontWeight: '700' },
  modelProgress:  { width: '100%', marginTop: 20 },
  modelTrack:     { width: '100%', height: 6, backgroundColor: Colors.border, borderRadius: 3, overflow: 'hidden', marginBottom: 8 },
  modelFill:      { height: 6, backgroundColor: Colors.primary, borderRadius: 3 },
  modelFillError: { backgroundColor: Colors.danger },
  modelLabel:     { fontSize: 12, color: Colors.textSecondary, textAlign: 'center' },
  grantButton: {
    width: '100%',
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 12,
  },
  grantText:   { fontSize: 16, fontWeight: '700', color: '#000' },
  skipButton:  { paddingVertical: 8 },
  skipText:    { fontSize: 14, color: Colors.textMuted },
  disabled:    { opacity: 0.6 },
});
