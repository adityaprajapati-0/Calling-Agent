import { useEffect, useState, useCallback } from 'react';
import { getDeviceFingerprint } from '../utils/deviceFingerprint';
import { devicesApi } from '../services/api';
import { useStore } from '../store';

interface DeviceStatus {
  fingerprint: string | null;
  aiCallsUsed: number;
  freeLimit: number;
  trialExhausted: boolean;
  registered: boolean;
  loading: boolean;
}

/**
 * useDeviceFingerprint — registers device with backend and keeps
 * free-tier usage in sync with both local store and backend.
 *
 * Called once after login in the app root or HomeScreen.
 */
export function useDeviceFingerprint(): DeviceStatus {
  const setUser = useStore((s) => s.setUser);
  const [status, setStatus] = useState<DeviceStatus>({
    fingerprint:    null,
    aiCallsUsed:    0,
    freeLimit:      20,
    trialExhausted: false,
    registered:     false,
    loading:        true,
  });

  const register = useCallback(async () => {
    try {
      const { fingerprint } = await getDeviceFingerprint();

      const res = await devicesApi.register({ device_fingerprint: fingerprint });
      const { ai_calls_used, free_limit, trial_exhausted } = res.data;

      setUser({
        aiCallsUsed: ai_calls_used,
        freeLimit:   free_limit,
      });

      setStatus({
        fingerprint,
        aiCallsUsed:    ai_calls_used,
        freeLimit:      free_limit,
        trialExhausted: trial_exhausted,
        registered:     true,
        loading:        false,
      });
    } catch {
      setStatus((s) => ({ ...s, loading: false }));
    }
  }, [setUser]);

  useEffect(() => {
    register();
  }, [register]);

  return status;
}
