let csrf = '';
export function setCsrf(value: string) { csrf = value; }
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
export async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api' + path, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: body === undefined ? undefined : JSON.stringify(body), signal });
  const data = await response.json().catch(() => ({ message: 'Не удалось прочитать ответ сервера' }));
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Ошибка запроса', response.status);
  }
  return data as T;
}
export function sendCommand(roomId: string, command: unknown, commandId = crypto.randomUUID()) {
  return api<{ version: number; replayed: boolean }>(`/rooms/${roomId}/commands`, { commandId, command });
}
export function navigate(values: Record<string, string>) { location.hash = new URLSearchParams(values).toString(); }
export function useRouteValue() { return new URLSearchParams(location.hash.slice(1)); }
