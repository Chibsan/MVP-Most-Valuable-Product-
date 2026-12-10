import React from "react";
import {
  NavigationContainer,
  DefaultTheme,
  DarkTheme,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import HomeScreen from "./screens/HomeScreen";
import ScanScreen from "./screens/ScanScreen";
import RankingScreen from "./screens/RankingScreen";
import ShopListScreen from "./screens/ShopListScreen";
import { ThemeProvider, useAppTheme } from "./constants/theme";
import { RankingPreferencesProvider } from "./constants/metrics";

const Stack = createNativeStackNavigator();

function AppNavigator() {
  const theme = useAppTheme();
  const baseNavTheme = theme.isDark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...baseNavTheme,
    colors: {
      ...baseNavTheme.colors,
      background: theme.background,
      card: theme.surface,
      text: theme.text,
      border: theme.border,
      primary: theme.primary,
    },
  };

  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style="auto" />
      <Stack.Navigator
        initialRouteName="Home"
        screenOptions={{
          headerStyle: { backgroundColor: theme.surface },
          headerTintColor: theme.text,
          headerTitleStyle: { color: theme.text },
        }}
      >
        <Stack.Screen
          name="Home"
          component={HomeScreen}
          options={{ title: "MVP4U" }}
        />
        <Stack.Screen
          name="Scan"
          component={ScanScreen}
          options={{ title: "Scan Product" }}
        />
        <Stack.Screen
          name="Ranking"
          component={RankingScreen}
          options={{ title: "Product Ranking" }}
        />
        <Stack.Screen
          name="ShopList"
          component={ShopListScreen}
          options={{ title: "In Home Shop List" }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <RankingPreferencesProvider>
          <AppNavigator />
        </RankingPreferencesProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
