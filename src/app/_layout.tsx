import { GeistMono_400Regular } from '@expo-google-fonts/geist-mono/400Regular';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono/500Medium';
import { GeistMono_600SemiBold } from '@expo-google-fonts/geist-mono/600SemiBold';
import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif/400Regular';
import { InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif/400Regular_Italic';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { iconFonts } from '../components/Icon';
import { SessionProvider, useSession } from '../lib/session';
import { ThemeProvider, fonts, useTheme } from '../lib/theme';

SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 300, fade: true });

function Navigator({ fontsReady }: { fontsReady: boolean }) {
  const { palette, scheme } = useTheme();
  const { ready } = useSession();

  useEffect(() => {
    // The native splash holds until the type and the saved pairing are ready,
    // then the boot press takes over on the same ground.
    if (fontsReady && ready) SplashScreen.hide();
  }, [fontsReady, ready]);

  return (
    <>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: palette.ground },
          headerTintColor: palette.accent,
          headerTitleStyle: { fontFamily: fonts.display, fontSize: 22, color: palette.ink },
          headerBackTitleStyle: { fontFamily: fonts.mono },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: palette.ground },
          animation: 'fade',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="pair" options={{ title: 'Pair', animation: 'ios_from_right' }} />
        <Stack.Screen name="home" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ title: 'Settings', animation: 'ios_from_right' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
    GeistMono_400Regular,
    GeistMono_500Medium,
    GeistMono_600SemiBold,
    ...iconFonts,
  });

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <SessionProvider>
          {/* A font that fails to load falls back to the platform face; it never blocks. */}
          <Navigator fontsReady={loaded || !!error} />
        </SessionProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
