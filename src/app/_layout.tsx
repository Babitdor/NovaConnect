import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SessionProvider } from '../lib/session';
import { mono, usePalette } from '../lib/theme';

export default function RootLayout() {
  const palette = usePalette();
  const scheme = useColorScheme();
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: palette.ground },
            headerTintColor: palette.accent,
            headerTitleStyle: { fontFamily: mono, color: palette.ink },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: palette.ground },
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="pair" options={{ title: 'Pair this phone' }} />
          <Stack.Screen name="tasks" options={{ title: 'Tasks' }} />
          <Stack.Screen name="task/[id]" options={{ title: 'Task' }} />
        </Stack>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
