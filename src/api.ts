const TOKEN_KEY = 'restoflow_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  requiredFeature?: string;
  constructor(message: string, status: number, requiredFeature?: string) {
    super(message);
    this.status = status;
    this.requiredFeature = requiredFeature;
  }
}

export async function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api${path}`, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let errBody: { error?: string; requiredFeature?: string } = {};
    if (contentType.includes('application/json')) {
      errBody = await res.json().catch(() => ({}));
    }
    throw new ApiError(
      errBody.error || `Erreur serveur (${res.status})`,
      res.status,
      errBody.requiredFeature
    );
  }
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}
