export function collectSearchResults(settledResults) {
  const results = [];
  let failureCount = 0;

  for (const item of settledResults) {
    if (item?.status === 'fulfilled' && Array.isArray(item.value)) {
      results.push(item.value);
    } else {
      results.push([]);
      failureCount++;
    }
  }

  return {
    results,
    failureCount,
    allFailed: settledResults.length > 0 && failureCount === settledResults.length
  };
}

export function getSafeHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;

  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    const normalized = url.href;
    return normalized.length <= 1000 ? normalized : null;
  } catch {
    return null;
  }
}
