export function getTelegramErrorCode(error) {
  return Number(error?.error_code || error?.error?.error_code || 0);
}

export function getTelegramRetryAfter(error) {
  const seconds = Number(
    error?.parameters?.retry_after ??
    error?.error?.parameters?.retry_after ??
    error?.payload?.parameters?.retry_after
  );
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(3600, seconds) : null;
}

export function isRetryableTelegramError(error) {
  const code = getTelegramErrorCode(error);
  return code === 429 || code >= 500 || code === 0;
}

export function getBroadcastRetryDelay(error, attempt) {
  const retryAfter = getTelegramRetryAfter(error);
  if (retryAfter) return retryAfter;

  const safeAttempt = Math.max(1, Math.min(10, Number(attempt) || 1));
  return Math.min(900, 15 * (2 ** (safeAttempt - 1)));
}

export function getTelegramErrorMessage(error) {
  return String(error?.description || error?.message || 'Telegram delivery failed').slice(0, 500);
}
