import { useEffect, useRef } from 'react';
import { NativeEventEmitter, NativeModules } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useStore } from '../store';
import { CallEventBroadcaster } from '../native/CallEventBroadcaster';

const { PermissionsModule } = NativeModules;

/**
 * useCallScreening — subscribes to native call screening events and
 * drives navigation/store updates when a call is screened.
 *
 * Mount once at the app root (in App.tsx or a top-level screen).
 *
 * Events consumed:
 *   onCallScreeningResult → { number, action, category, confidence, timestamp }
 */
export function useCallScreening() {
  const navigation = useNavigation<any>();
  const { setLiveCall, prependCall } = useStore((s) => ({
    setLiveCall:  s.setLiveCall,
    prependCall:  s.prependCall,
  }));

  const emitterRef = useRef<ReturnType<typeof CallEventBroadcaster.createEmitter> | null>(null);

  useEffect(() => {
    emitterRef.current = CallEventBroadcaster.createEmitter();
    const subscription = emitterRef.current.addListener(
      'onCallScreeningResult',
      (event: {
        number: string;
        action: string;
        category: string;
        confidence: number;
        timestamp: number;
      }) => {
        const { number, action, category, confidence, timestamp } = event;

        if (action === 'forward' || action === 'notify_user') {
          navigation.navigate('LiveCall', {
            callId: `local_${timestamp}`,
            callerNumber: number,
          });
        }

        setLiveCall({
          callerNumber:    number,
          classification:  category,
          confidence,
          spamProbability: category === 'scam' || category === 'promotional' ? confidence : 0,
          isActive:        action !== 'block',
        });

        if (action === 'block') {
          prependCall({
            id:            `local_${timestamp}`,
            caller_number: number,
            classification: category,
            confidence,
            urgency_score:  0,
            ai_summary:    `Auto-blocked ${category} call`,
            action_taken:  'block',
            escalated:     false,
            duration_secs: 0,
            created_at:    new Date(timestamp).toISOString(),
          });
        }
      }
    );

    return () => subscription.remove();
  }, [navigation, setLiveCall, prependCall]);
}
