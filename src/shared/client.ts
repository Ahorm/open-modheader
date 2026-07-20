// UI-side messaging client with typed envelope (spec §11.12).
import { createMessage, type MessageType, type PayloadByType, type ExtensionResponse } from '@core/messages';

export class ClientError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export async function send<T extends MessageType, R = unknown>(
  type: T,
  payload: PayloadByType[T],
): Promise<R> {
  const response = (await chrome.runtime.sendMessage(
    createMessage(type, payload),
  )) as ExtensionResponse<R>;
  if (!response) {
    throw new ClientError('ERR_UNKNOWN', 'No response from the extension service worker.');
  }
  if (!response.ok || response.data === undefined) {
    throw new ClientError(response.error?.code ?? 'ERR_UNKNOWN', response.error?.message ?? 'Unknown error');
  }
  return response.data;
}

/** Request host permissions from a UI page — must be called from a user gesture. */
export async function requestOrigins(origins: string[]): Promise<boolean> {
  if (origins.length === 0) return true;
  const granted = await chrome.permissions.request({ origins });
  if (granted) {
    await send('RULES_RECOMPILE', {});
  }
  return granted;
}

export async function containsOrigins(origins: string[]): Promise<boolean> {
  if (origins.length === 0) return true;
  return chrome.permissions.contains({ origins });
}
