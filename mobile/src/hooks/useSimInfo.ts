import { useEffect, useState } from 'react';
import { NativeModules } from 'react-native';

const { SimInfoModule } = NativeModules;

export interface SimSlot {
  slotIndex: number;
  subscriptionId: number;
  carrierName: string;
  displayName: string;
  countryCode: string;
  number: string;
  isEsim: boolean;
}

interface SimInfo {
  slots: SimSlot[];
  activeCount: number;
  defaultCallSim: { slotIndex: number; subscriptionId: number; carrierName: string } | null;
  loading: boolean;
}

export function useSimInfo(): SimInfo {
  const [state, setState] = useState<SimInfo>({
    slots: [],
    activeCount: 0,
    defaultCallSim: null,
    loading: true,
  });

  useEffect(() => {
    if (!SimInfoModule) {
      setState((s) => ({ ...s, loading: false }));
      return;
    }

    Promise.all([
      SimInfoModule.getSimSlots(),
      SimInfoModule.getActiveSimCount(),
      SimInfoModule.getDefaultCallSim(),
    ])
      .then(([slots, activeCount, defaultCallSim]) => {
        setState({ slots, activeCount, defaultCallSim, loading: false });
      })
      .catch(() => {
        setState((s) => ({ ...s, loading: false }));
      });
  }, []);

  return state;
}
