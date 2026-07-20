export type Result<T, E = AppFailure> = { ok: true; value: T } | { ok: false; error: E };

export interface AppFailure {
  code: string;
  message: string;
  details?: unknown;
}

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

export function unwrap<T, E>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`unwrap on error result: ${JSON.stringify(result.error)}`);
  return result.value;
}
