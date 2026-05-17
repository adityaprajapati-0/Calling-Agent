import { PermissionsAndroid, NativeModules } from 'react-native';

const { PermissionsModule, VoskModelModule } = NativeModules;

export type StepId =
  | 'phone_state'
  | 'contacts'
  | 'microphone'
  | 'notifications'
  | 'call_screening'
  | 'ai_model';

export async function isStepComplete(stepId: StepId): Promise<boolean> {
  switch (stepId) {
    case 'phone_state':
      return (
        (await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
        )) &&
        (await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
        ))
      );
    case 'contacts':
      return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);
    case 'microphone':
      return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    case 'notifications':
      return PermissionsModule?.isNotificationPermissionGranted?.() ?? true;
    case 'call_screening':
      return PermissionsModule?.isCallScreeningRole?.() ?? false;
    case 'ai_model':
      return VoskModelModule?.isReady?.() ?? false;
    default:
      return false;
  }
}

export async function findFirstIncompleteStep(
  stepIds: StepId[],
): Promise<number> {
  for (let i = 0; i < stepIds.length; i++) {
    if (!(await isStepComplete(stepIds[i]))) {
      return i;
    }
  }
  return stepIds.length;
}
