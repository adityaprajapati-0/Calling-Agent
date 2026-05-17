import { useCallback, useEffect, useState } from 'react';
import { NativeModules } from 'react-native';

const { PermissionsModule } = NativeModules;

export interface PermissionStatus {
  allGranted: boolean;
  missing: string[];
  callScreeningRole: boolean;
  loading: boolean;
}

/**
 * usePermissions — checks all required permissions and call screening role.
 *
 * Used by AppNavigator to decide whether to show Onboarding or Main on first launch.
 * Re-checks on every app foreground (use with AppState if needed).
 */
export function usePermissions(): PermissionStatus & { recheck: () => void } {
  const [status, setStatus] = useState<PermissionStatus>({
    allGranted:        false,
    missing:           [],
    callScreeningRole: false,
    loading:           true,
  });

  const check = useCallback(async () => {
    setStatus((s) => ({ ...s, loading: true }));
    try {
      const [permResult, hasRole] = await Promise.all([
        PermissionsModule?.checkAllPermissions() ?? { granted: false, missing: [] },
        PermissionsModule?.isCallScreeningRole() ?? false,
      ]);
      setStatus({
        allGranted:        permResult.granted && hasRole,
        missing:           permResult.missing ?? [],
        callScreeningRole: hasRole,
        loading:           false,
      });
    } catch {
      setStatus((s) => ({ ...s, loading: false }));
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  return { ...status, recheck: check };
}
