import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const INSTALL_UUID_KEY = 'spamify_install_uuid';

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function getOrCreateInstallUUID(): Promise<string> {
  let uuid = await AsyncStorage.getItem(INSTALL_UUID_KEY);
  if (!uuid) {
    uuid = generateUUID();
    await AsyncStorage.setItem(INSTALL_UUID_KEY, uuid);
  }
  return uuid;
}

async function sha256(input: string): Promise<string> {
  const { SpamifyNative } = NativeModules;
  if (SpamifyNative?.sha256) {
    return SpamifyNative.sha256(input);
  }
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    const char = input.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

export interface DeviceInfo {
  fingerprint: string;
  installUUID: string;
  platform: string;
}

export async function getDeviceFingerprint(): Promise<DeviceInfo> {
  const installUUID = await getOrCreateInstallUUID();

  let androidId = 'unknown';
  let deviceModel = (Platform.constants as unknown as Record<string, string>)?.Model || 'unknown';

  try {
    const { DeviceInfo: NativeDeviceInfo } = NativeModules;
    if (NativeDeviceInfo?.getAndroidId) {
      androidId = await NativeDeviceInfo.getAndroidId();
    }
  } catch {
    androidId = 'fallback';
  }

  const raw = `${androidId}::${deviceModel}::${installUUID}`;
  const fingerprint = await sha256(raw);

  return {
    fingerprint,
    installUUID,
    platform: Platform.OS,
  };
}
