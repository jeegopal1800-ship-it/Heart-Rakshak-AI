const DEFAULT_PRODUCTION_API_ORIGIN =
  'https://ais-pre-jiq54bzxlbsra5gh3dsuqt-697025503964.asia-southeast1.run.app';

/**
 * Resolves backend API URLs for both web hosting (relative `/api/*`)
 * and standalone Android WebView builds (`https://appassets.androidplatform.net` / `file://`).
 */
export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const configuredOrigin = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (configuredOrigin) {
    return `${configuredOrigin.replace(/\/+$/, '')}${normalizedPath}`;
  }

  if (typeof window !== 'undefined') {
    const origin = window.location.origin;
    const protocol = window.location.protocol;
    const win = window as unknown as {
      HeartRakshakAndroid?: unknown;
      HeartRakshakAndroidBle?: unknown;
    };
    const hasAndroidBridge = Boolean(win.HeartRakshakAndroid || win.HeartRakshakAndroidBle);
    const isAndroidLocalOrigin =
      origin === 'https://appassets.androidplatform.net' ||
      origin === 'https://localhost' ||
      protocol === 'file:';

    if (isAndroidLocalOrigin || hasAndroidBridge) {
      return `${DEFAULT_PRODUCTION_API_ORIGIN}${normalizedPath}`;
    }
  }

  return normalizedPath;
}

/**
 * Safely parses JSON responses from backend API endpoints and detects
 * HTML auth-wall redirects (such as preview cookie checks when an APK or
 * external browser calls an unauthenticated preview URL).
 */
export async function parseApiJsonResponse<T extends { error?: string }>(
  response: Response,
  fallbackError: string
): Promise<T> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const redirectedToAuthGate =
    response.redirected &&
    (response.url.includes('__cookie_check') || response.url.includes('accounts.google.com'));

  if (redirectedToAuthGate || contentType.includes('text/html')) {
    throw new Error(
      'AI सर्वर सीधे उपलब्ध नहीं है (यह लिंक लॉगिन/ऑथ की मांग कर रहा है)। कृपया अपना पब्लिक बैकएंड URL (VITE_API_BASE_URL) सेट करें या Google AI Studio के बाहर अपना Node सर्वर (.env के साथ) चलाएं।'
    );
  }

  let payload: T;
  try {
    payload = (await response.json()) as T;
  } catch {
    if (!response.ok) {
      throw new Error(`${fallbackError} (HTTP ${response.status})`);
    }
    throw new Error(fallbackError);
  }

  if (!response.ok) {
    throw new Error(
      typeof payload?.error === 'string' && payload.error.trim().length > 0
        ? payload.error
        : fallbackError
    );
  }

  return payload;
}
