import { create } from 'zustand';

export interface CallRecord {
  id: string;
  caller_number: string;
  classification: string;
  confidence: number;
  urgency_score: number;
  ai_summary: string;
  action_taken: string;
  escalated: boolean;
  duration_secs: number;
  created_at: string;
  transcript?: string;
}

export interface LiveCallState {
  callId: string | null;
  callerNumber: string;
  transcript: string;
  classification: string | null;
  confidence: number;
  urgencyScore: number;
  category: string | null;
  spamProbability: number;
  isActive: boolean;
  turnCount: number;
}

export type SubscriptionTier = 'free' | 'pro' | 'family';

export interface UserState {
  id: string | null;
  phone: string | null;
  plan: 'free' | 'premium';
  subscriptionTier: SubscriptionTier;
  sensitivity: 'low' | 'medium' | 'high';
  cloudAiOn: boolean;
  localOnly: boolean;
  totalBlocked: number;
  totalForwarded: number;
  isLoggedIn: boolean;
  aiCallsUsed: number;
  freeLimit: number;
  subscriptionPlan: string | null;
  subscriptionExpiry: number | null;
  // trialExhausted is NOT stored — derive via selectTrialExhausted(state)
}

interface AppStore {
  user: UserState;
  liveCall: LiveCallState;
  callHistory: CallRecord[];
  aiProtectionEnabled: boolean;

  setUser: (user: Partial<Omit<UserState, never>>) => void;
  clearUser: () => void;

  setLiveCall: (state: Partial<LiveCallState>) => void;
  appendTranscript: (chunk: string) => void;
  resetLiveCall: () => void;

  setCallHistory: (calls: CallRecord[]) => void;
  prependCall: (call: CallRecord) => void;
  removeCall: (id: string) => void;

  setAiProtection: (enabled: boolean) => void;
}

const defaultLiveCall: LiveCallState = {
  callId: null,
  callerNumber: '',
  transcript: '',
  classification: null,
  confidence: 0,
  urgencyScore: 0,
  category: null,
  spamProbability: 0,
  isActive: false,
  turnCount: 0,
};

const defaultUser: UserState = {
  id: null,
  phone: null,
  plan: 'free',
  subscriptionTier: 'free',
  sensitivity: 'medium',
  cloudAiOn: true,
  localOnly: false,
  totalBlocked: 0,
  totalForwarded: 0,
  isLoggedIn: false,
  aiCallsUsed: 0,
  freeLimit: 20,
  subscriptionPlan: null,
  subscriptionExpiry: null,
};

/** Derived selector — never stored to prevent stale flags */
export const selectTrialExhausted = (state: AppStore): boolean =>
  state.user.plan === 'free' && state.user.aiCallsUsed >= state.user.freeLimit;

export const useStore = create<AppStore>((set: (partial: Partial<AppStore> | ((state: AppStore) => Partial<AppStore>)) => void) => ({
  user: defaultUser,
  liveCall: defaultLiveCall,
  callHistory: [],
  aiProtectionEnabled: true,

  setUser: (partial: Partial<UserState>) =>
    set((state: AppStore) => ({
      user: { ...state.user, ...partial },
    })),

  clearUser: () => set({ user: defaultUser }),

  setLiveCall: (partial: Partial<LiveCallState>) =>
    set((state: AppStore) => ({ liveCall: { ...state.liveCall, ...partial } })),

  appendTranscript: (chunk: string) =>
    set((state: AppStore) => ({
      liveCall: {
        ...state.liveCall,
        transcript: state.liveCall.transcript
          ? `${state.liveCall.transcript} ${chunk}`
          : chunk,
      },
    })),

  resetLiveCall: () => set({ liveCall: defaultLiveCall }),

  setCallHistory: (calls: CallRecord[]) => set({ callHistory: calls }),

  prependCall: (call: CallRecord) =>
    set((state: AppStore) => ({ callHistory: [call, ...state.callHistory] })),

  removeCall: (id: string) =>
    set((state: AppStore) => ({
      callHistory: state.callHistory.filter((c: CallRecord) => c.id !== id),
    })),

  setAiProtection: (enabled: boolean) => set({ aiProtectionEnabled: enabled }),
}));
