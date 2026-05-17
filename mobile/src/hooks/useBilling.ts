import { useEffect, useState, useCallback, useRef } from 'react';
import { NativeModules, NativeEventEmitter, Alert } from 'react-native';
import { useStore } from '../store';
import { subscriptionsApi } from '../services/api';

const { BillingModule } = NativeModules;

export interface PlayProduct {
  product_id: string;
  name: string;
  description: string;
  price: string;
  currency: string;
  price_micros: number;
  offer_token: string;
}

interface BillingState {
  products: PlayProduct[];
  loading: boolean;
  purchasing: string | null;
  initialized: boolean;
}

/**
 * useBilling — wraps Google Play Billing flow for the Premium screen.
 *
 * Handles:
 *  - Billing client init
 *  - Product details fetch
 *  - Purchase flow (launchBillingFlow)
 *  - Server-side verification + acknowledgement
 *  - Restore purchases
 */
export function useBilling() {
  const setUser = useStore((s) => s.setUser);
  const [state, setState] = useState<BillingState>({
    products: [],
    loading: false,
    purchasing: null,
    initialized: false,
  });

  const emitterRef = useRef<ReturnType<typeof NativeEventEmitter.prototype.addListener> | null>(null);

  const init = useCallback(async () => {
    if (!BillingModule || state.initialized) return;
    setState((s) => ({ ...s, loading: true }));
    try {
      await BillingModule.initBilling();
      const products: PlayProduct[] = await BillingModule.queryProducts();
      setState({ products, loading: false, purchasing: null, initialized: true });
    } catch {
      setState((s) => ({ ...s, loading: false }));
    }
  }, [state.initialized]);

  const purchase = useCallback(async (productId: string) => {
    if (!BillingModule) {
      Alert.alert('Not Available', 'Google Play Billing is not available on this device.');
      return;
    }
    try {
      setState((s) => ({ ...s, purchasing: productId }));
      await BillingModule.launchBillingFlow(productId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to launch purchase';
      Alert.alert('Error', msg);
      setState((s) => ({ ...s, purchasing: null }));
    }
  }, []);

  const restore = useCallback(async () => {
    if (!BillingModule) return;
    setState((s) => ({ ...s, loading: true }));
    try {
      const purchases: Array<{ purchase_token: string; products: string[]; order_id: string }> =
        await BillingModule.queryActivePurchases();

      if (!purchases.length) {
        Alert.alert('No Purchases', 'No active subscriptions found on this Google account.');
        setState((s) => ({ ...s, loading: false }));
        return;
      }

      const latest = purchases[0];
      const res = await subscriptionsApi.verify({
        purchase_token: latest.purchase_token,
        product_id:     latest.products[0],
        order_id:       latest.order_id,
        package_name:   'com.spamifyai',
      });

      if (res.data.verified) {
        setUser({
          plan:               'premium',
          subscriptionPlan:   res.data.plan,
          subscriptionExpiry: res.data.expiry_time_ms,
        });
        Alert.alert('Restored!', 'Your subscription has been restored.');
      }
    } catch {
      Alert.alert('Restore Failed', 'Could not restore purchases.');
    } finally {
      setState((s) => ({ ...s, loading: false }));
    }
  }, [setUser]);

  useEffect(() => {
    if (!BillingModule) return;
    const emitter = new NativeEventEmitter(BillingModule);

    const purchaseSub = emitter.addListener('onPurchaseUpdated', async (event) => {
      const { purchase_token, products, order_id } = event;
      if (!purchase_token || !products?.length) return;

      setState((s) => ({ ...s, purchasing: products[0] }));
      try {
        const res = await subscriptionsApi.verify({
          purchase_token,
          product_id:   products[0],
          order_id,
          package_name: 'com.spamifyai',
        });

        if (res.data.verified) {
          await BillingModule.acknowledgePurchase(purchase_token);
          setUser({
            plan:               'premium',
            subscriptionPlan:   res.data.plan,
            subscriptionExpiry: res.data.expiry_time_ms,
          });
          Alert.alert('Welcome to Premium! 🎉', `${res.data.plan} is now active.`);
        }
      } catch {
        Alert.alert('Verification failed', 'Contact support if you were charged.');
      } finally {
        setState((s) => ({ ...s, purchasing: null }));
      }
    });

    const errorSub = emitter.addListener('onBillingError', (msg: string) => {
      Alert.alert('Billing Error', msg);
    });

    return () => {
      purchaseSub.remove();
      errorSub.remove();
    };
  }, [setUser]);

  return { ...state, purchase, restore, init };
}
