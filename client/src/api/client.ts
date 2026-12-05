import type { ApiErrorBody, ApiErrorCode } from '@schoolmoney/shared';

const TOKEN_KEY = 'sm-token';

export const tokenStorage = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* ignore */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ApiErrorCode | 'NETWORK_ERROR',
    message: string,
    public fieldErrors?: Record<string, string>,
  ) {
    super(message);
  }
}

type RequestOptions = { method?: string; body?: unknown; query?: Record<string, string | undefined> };

/** Fetch wrapper: JSON in/out, Bearer token, unified ApiError. */
export async function api<T>(path: string, { method = 'GET', body, query }: RequestOptions = {}): Promise<T> {
  const params = query ? new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1])).toString() : '';
  // absolute URL so it also works in Vitest (Node fetch does not resolve relative URLs)
  const url = new URL(`/api${path}${params ? `?${params}` : ''}`, window.location.origin).toString();
  const headers: Record<string, string> = {};
  const token = tokenStorage.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: isForm ? body : body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Brak połączenia z serwerem');
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    if (res.status === 401 && token) {
      tokenStorage.clear();
      window.dispatchEvent(new Event('sm:unauthorized'));
    }
    throw new ApiError(res.status, err?.code ?? 'VALIDATION_ERROR', err?.message ?? 'Wystąpił nieoczekiwany błąd', err?.fieldErrors);
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Wystąpił nieoczekiwany błąd';
}
