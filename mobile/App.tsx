import Ionicons from '@expo/vector-icons/Ionicons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { onSessionEnd, restoreSession } from './src/data/api';
import AuthScreen from './src/screens/AuthScreen';
import PlanScreen from './src/screens/PlanScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import SummaryScreen from './src/screens/SummaryScreen';
import TransactionsScreen from './src/screens/TransactionsScreen';
import TripsScreen from './src/screens/TripsScreen';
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
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {email === null ? (
        <AuthScreen onDone={setEmail} />
      ) : (
        <NavigationContainer theme={{ ...base, colors: { ...base.colors, primary: c.blue, background: c.bg, card: c.card, border: c.line, text: c.text } }}>
          <Tabs.Navigator screenOptions={({ route }) => ({
            headerShown: false,
            tabBarIcon: ({ color, size }) => <Ionicons name={icons[route.name as keyof typeof icons]} color={color} size={size} />,
          })}>
            <Tabs.Screen name="Summary" component={SummaryScreen} />
            <Tabs.Screen name="Transactions" component={TransactionsScreen} />
            <Tabs.Screen name="Plan" component={PlanScreen} />
            <Tabs.Screen name="Trips" component={TripsScreen} />
            <Tabs.Screen name="Settings">{() => <SettingsScreen email={email} />}</Tabs.Screen>
          </Tabs.Navigator>
        </NavigationContainer>
      )}
    </SafeAreaProvider>
  );
}
