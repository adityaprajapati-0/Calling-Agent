import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  NativeModules,
  NativeEventEmitter,
} from 'react-native';
import { Colors } from '../theme/colors';
import { AppIcon } from '../components/AppIcon';
import { useStore, selectTrialExhausted } from '../store';
import { subscriptionsApi } from '../services/api';

const { BillingModule } = NativeModules;
const billingEmitter = BillingModule ? new NativeEventEmitter(BillingModule) : null;

interface Plan {
  productId: string;
  name: string;
  tagline: string;
  price: string;
  features: string[];
  highlighted: boolean;
}

const PLANS: Plan[] = [
  {
    productId: 'spamify_smart_monthly',
    name: 'Smart Protect',
    tagline: 'Essential AI screening',
    price: '₹99/mo',
    features: [
      'Unlimited AI call screening',
      'Local STT + TFLite classification',
      'Spam history & transcripts',
      'Community spam blacklist',
    ],
    highlighted: false,
  },
  {
    productId: 'spamify_pro_monthly',
    name: 'AI Pro',
    tagline: 'Cloud-powered intelligence',
    price: '₹249/mo',
    features: [
      'Everything in Smart Protect',
      'Gemma cloud AI escalation',
      'Priority classification queue',
      'Advanced analytics dashboard',
      'Export call history (CSV)',
    ],
    highlighted: true,
  },
  {
    productId: 'spamify_family_monthly',
    name: 'Family Shield',
    tagline: 'Protect up to 5 devices',
    price: '₹499/mo',
    features: [
      'Everything in AI Pro',
      '5 device licences',
      'Family spam sync',
      'Dedicated support',
    ],
    highlighted: false,
  },
];

interface Props {
  onDismiss?: () => void;
  isPaywall?: boolean;
}

export const PremiumScreen: React.FC<Props> = ({ onDismiss, isPaywall = false }) => {
  const { user, setUser } = useStore((s) => ({ user: s.user, setUser: s.setUser }));
  const trialExhausted = useStore(selectTrialExhausted);
  const [loading, setLoading] = useState(false);
  const [playProducts, setPlayProducts] = useState<Record<string, string>>({});
  const [purchasing, setPurchasing] = useState<string | null>(null);

  const initBilling = useCallback(async () => {
    if (!BillingModule) return;
    try {
      await BillingModule.initBilling();
      const products = await BillingModule.queryProducts();
      const priceMap: Record<string, string> = {};
      products.forEach((p: { product_id: string; price: string }) => {
        priceMap[p.product_id] = p.price;
      });
      setPlayProducts(priceMap);
    } catch {
      /* non-fatal — fall back to hardcoded prices */
    }
  }, []);

  useEffect(() => {
    initBilling();

    const purchaseSub = billingEmitter?.addListener('onPurchaseUpdated', async (event) => {
      const { purchase_token, products } = event;
      if (!purchase_token || !products?.length) return;

      try {
        setPurchasing(products[0]);
        const result = await subscriptionsApi.verify({
          purchase_token,
          product_id: products[0],
          order_id: event.order_id,
          package_name: 'com.spamifyai',
        });

        if (result.data.verified) {
          await BillingModule?.acknowledgePurchase(purchase_token);
          setUser({
            plan: 'premium',
            subscriptionPlan: result.data.plan,
            subscriptionExpiry: result.data.expiry_time_ms,
          });
          Alert.alert('Welcome to Premium! 🎉', `You now have ${result.data.plan} active.`, [
            { text: 'Continue', onPress: onDismiss },
          ]);
        }
      } catch {
        Alert.alert('Purchase Error', 'Could not verify purchase. Contact support if charged.');
      } finally {
        setPurchasing(null);
      }
    });

    const errorSub = billingEmitter?.addListener('onBillingError', (msg: string) => {
      Alert.alert('Billing Error', msg);
    });

    return () => {
      purchaseSub?.remove();
      errorSub?.remove();
    };
  }, [initBilling, onDismiss, setUser]);

  const handlePurchase = async (productId: string) => {
    // ── DEV mock mode ───────────────────────────────────────────────────────
    if (__DEV__) {
      Alert.alert(
        '🧪 Dev Mock Purchase',
        `Simulating purchase of ${productId}`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Simulate Success',
            onPress: () => {
              const plan = PLANS.find((p) => p.productId === productId);
              setUser({
                plan: 'premium',
                subscriptionPlan: plan?.name ?? productId,
                subscriptionExpiry: Date.now() + 30 * 24 * 60 * 60 * 1000,
                subscriptionTier:
                  productId.includes('family') ? 'family'
                  : productId.includes('pro')   ? 'pro'
                  : 'free',
              });
              Alert.alert('✅ Mock Activated', `${plan?.name} plan active in dev mode.`, [
                { text: 'OK', onPress: onDismiss },
              ]);
            },
          },
        ],
      );
      return;
    }
    // ── Production path ────────────────────────────────────────────────────
    if (!BillingModule) {
      Alert.alert('Not Available', 'Google Play Billing is not available on this device.');
      return;
    }
    try {
      setLoading(true);
      await BillingModule.launchBillingFlow(productId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to launch purchase flow';
      Alert.alert('Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async () => {
    if (!BillingModule) return;
    try {
      setLoading(true);
      const purchases = await BillingModule.queryActivePurchases();
      if (!purchases || purchases.length === 0) {
        Alert.alert('No Purchases', 'No active subscriptions found on this Google account.');
        return;
      }
      const latest = purchases[0];
      const result = await subscriptionsApi.verify({
        purchase_token: latest.purchase_token,
        product_id: latest.products[0],
        order_id: latest.order_id,
        package_name: 'com.spamifyai',
      });
      if (result.data.verified) {
        setUser({
          plan: 'premium',
          subscriptionPlan: result.data.plan,
          subscriptionExpiry: result.data.expiry_time_ms,
        });
        Alert.alert('Restored!', 'Your subscription has been restored.');
        onDismiss?.();
      }
    } catch {
      Alert.alert('Restore Failed', 'Could not restore purchases. Try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>

      {isPaywall && (
        <View style={styles.paywallBanner}>
          <AppIcon name="shield" size={48} color={Colors.primary} style={styles.paywallIcon} />
          <Text style={styles.paywallTitle}>Free screenings used up</Text>
          <Text style={styles.paywallSubtitle}>
            You've used {user.aiCallsUsed}/{user.freeLimit} free AI screenings.{'\n'}
            {trialExhausted ? ' Upgrade to resume AI protection.' : ' Upgrade for unlimited access.'}
          </Text>
        </View>
      )}

      {!isPaywall && (
        <View style={styles.header}>
          <AppIcon name="workspace-premium" size={48} color={Colors.primary} style={styles.paywallIcon} />
          <Text style={styles.headerTitle}>Upgrade to Premium</Text>
          <Text style={styles.headerSubtitle}>
            Unlimited AI call screening. Total privacy.
          </Text>
        </View>
      )}

      {PLANS.map((plan) => (
        <View
          key={plan.productId}
          style={[styles.planCard, plan.highlighted && styles.planCardHighlighted]}>
          {plan.highlighted && (
            <View style={styles.popularBadge}>
              <Text style={styles.popularText}>MOST POPULAR</Text>
            </View>
          )}

          <View style={styles.planHeader}>
            <View>
              <Text style={styles.planName}>{plan.name}</Text>
              <Text style={styles.planTagline}>{plan.tagline}</Text>
            </View>
            <View style={styles.priceBox}>
              <Text style={[styles.planPrice, plan.highlighted && styles.planPriceHighlighted]}>
                {playProducts[plan.productId] || plan.price}
              </Text>
            </View>
          </View>

          {plan.features.map((f) => (
            <View key={f} style={styles.featureRow}>
              <AppIcon name="check-circle" size={16} color={Colors.success} />
              <Text style={styles.featureText}>{f}</Text>
            </View>
          ))}

          <TouchableOpacity
            style={[
              styles.ctaButton,
              plan.highlighted && styles.ctaButtonHighlighted,
              loading && styles.ctaButtonDisabled,
            ]}
            onPress={() => handlePurchase(plan.productId)}
            disabled={loading || purchasing !== null}>
            {purchasing === plan.productId ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.ctaText}>
                {user.plan === 'premium' && user.subscriptionPlan === plan.name
                  ? 'Active Plan'
                  : 'Get Started'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      ))}

      <View style={styles.footer}>
        <TouchableOpacity onPress={handleRestore} disabled={loading}>
          <Text style={styles.restoreText}>Restore Purchases</Text>
        </TouchableOpacity>
        <Text style={styles.legalText}>
          Subscriptions auto-renew monthly. Cancel anytime in Play Store.
        </Text>
        {onDismiss && (
          <TouchableOpacity onPress={onDismiss} style={styles.dismissButton}>
            <Text style={styles.dismissText}>
              {isPaywall ? 'Continue with limited access' : 'Maybe later'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 20, paddingBottom: 40 },
  paywallBanner: {
    alignItems: 'center',
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 16,
    padding: 24,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: Colors.warning,
  },
  paywallIcon: { marginBottom: 8 },
  paywallTitle: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
  paywallSubtitle: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  header: { alignItems: 'center', marginBottom: 24 },
  headerTitle: { fontSize: 24, fontWeight: '700', color: Colors.textPrimary },
  headerSubtitle: { fontSize: 14, color: Colors.textSecondary, marginTop: 4 },
  planCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  planCardHighlighted: {
    borderColor: Colors.primary,
    borderWidth: 2,
    backgroundColor: Colors.surfaceAlt,
  },
  popularBadge: {
    backgroundColor: Colors.primary,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 4,
    alignSelf: 'flex-start',
    marginBottom: 12,
  },
  popularText: { color: '#fff', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  planHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 },
  planName: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
  planTagline: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  priceBox: { alignItems: 'flex-end' },
  planPrice: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
  planPriceHighlighted: { color: Colors.primary },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  featureCheck: { color: Colors.success, fontWeight: '700', marginRight: 8, fontSize: 14 },
  featureText: { fontSize: 14, color: Colors.textSecondary, flex: 1 },
  ctaButton: {
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  ctaButtonHighlighted: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  ctaButtonDisabled: { opacity: 0.6 },
  ctaText: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  footer: { alignItems: 'center', marginTop: 8 },
  restoreText: { fontSize: 14, color: Colors.primary, marginBottom: 12 },
  legalText: { fontSize: 11, color: Colors.textMuted, textAlign: 'center', lineHeight: 16, marginBottom: 16 },
  dismissButton: { paddingVertical: 8 },
  dismissText: { fontSize: 14, color: Colors.textMuted },
});
