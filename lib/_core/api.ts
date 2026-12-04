import { Platform } from "react-native";
import { getApiBaseUrl } from "@/constants/oauth";
import * as Auth from "./auth";

type OAuthUser = {
  id: number;
  openId: string;
  name: string | null;
  email: string | null;
  loginMethod: string | null;
  lastSignedIn: string;
};

export async function apiCall<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };

  if (Platform.OS !== "web") {
    const sessionToken = await Auth.getSessionToken();
    if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  }

  const baseUrl = getApiBaseUrl();
  const cleanBaseUrl = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = baseUrl ? `${cleanBaseUrl}${cleanEndpoint}` : endpoint;

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      credentials: "include",
    });

    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = "The request could not be completed.";
      try {
        const errorJson = JSON.parse(errorText) as {
          error?: string;
          message?: string;
        };
        errorMessage = errorJson.error || errorJson.message || errorMessage;
      } catch {
        // Do not expose arbitrary server response text in an exception or log.
      }
      throw new Error(
        errorMessage || `API request failed (${response.status}).`,
      );
    }

    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return (await response.json()) as T;
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : {}) as T;
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error("The request could not be completed.");
  }
}

export async function exchangeOAuthCode(
  code: string,
  state: string,
): Promise<{ sessionToken: string; user: OAuthUser }> {
  if (!code || !state) throw new Error("Missing OAuth callback parameters.");
  const params = new URLSearchParams({ code, state });
  const result = await apiCall<{ app_session_id: string; user: OAuthUser }>(
    `/api/oauth/mobile?${params.toString()}`,
  );
  if (!result.app_session_id)
    throw new Error("Authentication did not return a session.");
  return { sessionToken: result.app_session_id, user: result.user };
}

export async function logout(): Promise<void> {
  await apiCall<void>("/api/auth/logout", { method: "POST" });
}

export async function getMe(): Promise<OAuthUser | null> {
  try {
    const result = await apiCall<{ user: OAuthUser | null }>("/api/auth/me");
    return result.user || null;
  } catch {
    return null;
  }
}

export async function establishSession(token: string): Promise<boolean> {
  if (!token || token.length < 8) return false;
  try {
    const baseUrl = getApiBaseUrl();
    const url = `${baseUrl.replace(/\/$/, "")}/api/auth/session`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      credentials: "include",
    });
    return response.ok;
  } catch {
    return false;
  }
}
