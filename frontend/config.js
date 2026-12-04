import { Platform } from "react-native";
import Constants from "expo-constants";

export function resolveApiUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configuredUrl) {
    return configuredUrl.replace(/\/+$/, "");
  }

  let hostname = "localhost";
  let port = "";
  let isHttps = false;
  let origin = "";

  if (
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    window.location
  ) {
    hostname = window.location.hostname || "localhost";
    port = window.location.port || "";
    isHttps = window.location.protocol === "https:";
    origin = window.location.origin || "";
  } else {
    const hostUri =
      Constants.expoConfig?.hostUri ||
      Constants.manifest2?.extra?.expoClient?.hostUri ||
      "";
    hostname = hostUri ? hostUri.split(":")[0] : "localhost";
  }

  // GitHub Codespaces: rewrite any Expo dev port (e.g. -8081, -8082) -> -8000
  if (hostname.endsWith(".app.github.dev")) {
    if (/-8000(?=\.app\.github\.dev$)/.test(hostname)) {
      return origin || `https://${hostname}`;
    }
    const backendHost = hostname.replace(
      /-\d+(?=\.app\.github\.dev$)/,
      "-8000",
    );
    return `https://${backendHost}`;
  }

  // Gitpod: rewrite any Expo dev port prefix -> 8000-
  if (hostname.includes(".gitpod.io")) {
    if (/^8000-/.test(hostname)) {
      return origin || `https://${hostname}`;
    }
    const backendHost = hostname.replace(/^\d+-/, "8000-");
    return `https://${backendHost}`;
  }

  // Same-origin when web bundle is served directly by FastAPI (e.g. port 8000 or reverse proxy)
  if (
    Platform.OS === "web" &&
    origin &&
    (port === "8000" || (!port && isHttps))
  ) {
    return origin;
  }

  // Standard Local / LAN development
  const protocol = isHttps ? "https:" : "http:";
  return `${protocol}//${hostname}:8000`;
}

export const API_URL = resolveApiUrl();
