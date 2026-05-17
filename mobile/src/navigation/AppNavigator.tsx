import React, { useEffect, useRef, useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StyleSheet, View, Animated, Easing } from 'react-native';
import { isOnboardingComplete, markOnboardingComplete } from '../utils/onboardingStorage';
import { findFirstIncompleteStep } from '../utils/onboardingSteps';
import { HomeScreen } from '../screens/HomeScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SmsScreen } from '../screens/SmsScreen';
import { LiveCallScreen } from '../screens/LiveCallScreen';
import { PremiumScreen } from '../screens/PremiumScreen';
import { OnboardingScreen } from '../screens/OnboardingScreen';
import { VoiceAgentScreen } from '../screens/VoiceAgentScreen';
import { TalkWithAiScreen } from '../screens/TalkWithAiScreen';
import { Colors } from '../theme/colors';
import { useCallScreening } from '../hooks/useCallScreening';
import { AppIcon, IconName } from '../components/AppIcon';

const ONBOARDING_STEP_IDS = [
  'phone_state',
  'contacts',
  'microphone',
  'notifications',
  'call_screening',
  'ai_model',
] as const;

export type RootStackParamList = {
  Onboarding:  undefined;
  Main:        undefined;
  LiveCall:    { callId: string; callerNumber: string };
  Premium:     { isPaywall?: boolean };
  VoiceAgent:  undefined;
  TalkWithAi:  undefined;
};

export type TabParamList = {
  Home: undefined;
  Sms: undefined;
  History: undefined;
  Settings: undefined;
};

const TAB_ICONS: Record<keyof TabParamList, IconName> = {
  Home: 'shield',
  Sms: 'sms',
  History: 'history',
  Settings: 'settings',
};

const Tab = createBottomTabNavigator<TabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

const MainTabs: React.FC = () => (
  <Tab.Navigator
    screenOptions={({ route }) => ({
      headerShown: false,
      tabBarStyle: styles.tabBar,
      tabBarActiveTintColor: Colors.primary,
      tabBarInactiveTintColor: Colors.textMuted,
      tabBarIcon: ({ focused, color }) => (
        <AppIcon name={TAB_ICONS[route.name]} size={22} color={color} />
      ),
      tabBarLabelStyle: styles.tabLabel,
      tabBarItemStyle: styles.tabItem,
    })}>
    <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Home' }} />
    <Tab.Screen name="Sms" component={SmsScreen} options={{ title: 'SMS' }} />
    <Tab.Screen name="History" component={HistoryScreen} options={{ title: 'History' }} />
    <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
  </Tab.Navigator>
);

const CallScreeningBridge: React.FC = () => {
  useCallScreening();
  return null;
};

// Pure white fade-in → hold → fade-out splash (no logo, no spinner)
const FadeSplash: React.FC = () => {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(opacity, { toValue: 1, duration: 300, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      Animated.delay(500),
      Animated.timing(opacity, { toValue: 0, duration: 400, easing: Easing.in(Easing.ease), useNativeDriver: true }),
    ]).start();
  }, []);
  return <Animated.View style={[styles.splash, { opacity }]} />;
};

export const AppNavigator: React.FC = () => {
  const [initialRoute, setInitialRoute] = useState<'Onboarding' | 'Main' | null>(null);

  useEffect(() => {
    (async () => {
      let done = await isOnboardingComplete();
      if (!done) {
        const firstIncomplete = await findFirstIncompleteStep([...ONBOARDING_STEP_IDS]);
        if (firstIncomplete >= ONBOARDING_STEP_IDS.length) {
          await markOnboardingComplete();
          done = true;
        }
      }
      setInitialRoute(done ? 'Main' : 'Onboarding');
    })();
  }, []);

  if (!initialRoute) {
    return <FadeSplash />;
  }

  return (
    <NavigationContainer>
      <CallScreeningBridge />
      <Stack.Navigator initialRouteName={initialRoute} screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Onboarding" options={{ animation: 'fade' }}>
          {({ navigation }) => (
            <OnboardingScreen
              onComplete={async () => {
                await markOnboardingComplete();
                navigation.replace('Main');
              }}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="Main" component={MainTabs} />
        <Stack.Screen
          name="VoiceAgent"
          component={VoiceAgentScreen}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="TalkWithAi"
          component={TalkWithAiScreen}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="LiveCall"
          component={LiveCallScreen}
          options={{ animation: 'slide_from_bottom', gestureEnabled: false }}
        />
        <Stack.Screen
          name="Premium"
          options={{ animation: 'slide_from_bottom', presentation: 'modal', headerShown: false }}>
          {({ navigation, route }) => (
            <PremiumScreen
              isPaywall={route.params?.isPaywall}
              onDismiss={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  splash: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFFFFF',
  },

  tabBar: {
    backgroundColor: Colors.surface,
    borderTopColor:  Colors.border,
    borderTopWidth:  1,
    height:          64,
    paddingBottom:   8,
    paddingTop:      6,
    shadowColor:     '#000',
    shadowOffset:    { width: 0, height: -2 },
    shadowOpacity:   0.06,
    shadowRadius:    6,
    elevation:       8,
  },
  tabLabel: {
    fontSize:    11,
    fontWeight:  '600',
  },
  tabItem: {
    borderRadius: 8,
  },
});
