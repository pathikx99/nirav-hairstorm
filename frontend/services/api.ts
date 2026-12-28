/**
 * API Client — Nirav Hairstorm Backend
 */

export function getApiBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined" && window.location.hostname) {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return `http://${host}:8000/api/v1`;
    }
    return `${window.location.origin}/api/v1`;
  }
  return "http://localhost:8000/api/v1";
}

export const API_BASE_URL = getApiBaseUrl();

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

  const headers = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorDetail = `HTTP ${response.status} ${response.statusText}`;
    try {
      const errorJson = await response.json();
      const rawDetail = errorJson?.error?.detail ?? errorJson?.detail;
      if (rawDetail) {
        errorDetail =
          typeof rawDetail === "string"
            ? rawDetail
            : Array.isArray(rawDetail)
            ? rawDetail.map((d: { msg?: string }) => d.msg || JSON.stringify(d)).join(", ")
            : JSON.stringify(rawDetail);
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(errorDetail);
  }

  return response.json();
}
