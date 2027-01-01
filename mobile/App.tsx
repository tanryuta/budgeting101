import Ionicons from '@expo/vector-icons/Ionicons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { onSessionEnd, restoreSession } from './src/data/api';
import AuthScreen from './src/screens/AuthScreen';
import PlanScreen from './src/screens/PlanScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import SummaryScreen from './src/screens/SummaryScreen';
import TransactionsScreen from './src/screens/TransactionsScreen';
import TripsScreen from './src/screens/TripsScreen';
import { Backdrop, Glass, LookProvider } from './src/ui/glass';
import { useTheme } from './src/ui/theme';

const Tabs = createBottomTabNavigator();
const icons = { Summary: 'pie-chart', Transactions: 'list', Plan: 'trending-up', Trips: 'airplane', Settings: 'settings' } as const;

export default function App() {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  // undefined while the saved session is being read, null when signed out.
  const [email, setEmail] = useState<string | null>();

  useEffect(() => {
    onSessionEnd(() => setEmail(null));
    restoreSession().then(setEmail, () => setEmail(null));
  }, []);

  if (email === undefined) return null;
  const base = dark ? DarkTheme : DefaultTheme;
  // Screens are see-through, so the one backdrop below shows behind every tab.
  const colors = { ...base.colors, primary: c.blue, background: 'transparent', card: c.card, border: c.line, text: c.text };
  return (
    <SafeAreaProvider>
      <LookProvider>
        <StatusBar style="auto" />
        <Backdrop />
        {email === null ? (
          <AuthScreen onDone={setEmail} />
        ) : (
          <NavigationContainer theme={{ ...base, colors }}>
            <Tabs.Navigator screenOptions={({ route }) => ({
              headerShown: false,
              tabBarIcon: ({ color, size }) => <Ionicons name={icons[route.name as keyof typeof icons]} color={color} size={size} />,
              tabBarActiveTintColor: c.blue,
              tabBarInactiveTintColor: c.sub,
              // The bar floats over the screen and blurs what scrolls under it. Screens leave room for it
              // with useBottomSpace() in src/ui/kit.tsx.
              tabBarStyle: styles.tabBar,
              tabBarBackground: () => <Glass kind="bar" blur style={StyleSheet.absoluteFill} />,
            })}>
              <Tabs.Screen name="Summary" component={SummaryScreen} />
              <Tabs.Screen name="Transactions" component={TransactionsScreen} />
              <Tabs.Screen name="Plan" component={PlanScreen} />
              <Tabs.Screen name="Trips" component={TripsScreen} />
              <Tabs.Screen name="Settings">{() => <SettingsScreen email={email} />}</Tabs.Screen>
            </Tabs.Navigator>
          </NavigationContainer>
        )}
      </LookProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  tabBar: { position: 'absolute', backgroundColor: 'transparent', borderTopWidth: 0, elevation: 0 },
});
