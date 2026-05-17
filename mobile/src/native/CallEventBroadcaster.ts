import { NativeEventEmitter, NativeModules } from 'react-native';

const { CallScreeningModule } = NativeModules;

export const CallEventBroadcaster = {
  createEmitter: () => new NativeEventEmitter(CallScreeningModule),
  EVENT_RESULT:  'onCallScreeningResult' as const,
};
