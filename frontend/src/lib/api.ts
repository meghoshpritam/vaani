export interface Transcript {
  id: string;
  text: string;
  audio_available: boolean;
  created_at: string;
  updated_at: string;
}

export function apiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (configured) return configured.replace(/\/$/, "");
  if (typeof window === "undefined") return "";
  if (window.location.port === "3000") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return "";
}

export function websocketUrl(path: string): string {
  const configured = process.env.NEXT_PUBLIC_WS_BASE_URL;
  if (configured) return `${configured.replace(/\/$/, "")}${path}`;
  const base = apiBaseUrl();
  if (!base) {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}${path}`;
  }
  return `${base.replace(/^http/, "ws")}${path}`;
}

export async function apiFetch(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(`${apiBaseUrl()}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
}
