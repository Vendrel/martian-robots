/** Pure URL/hash handling for exported application state. */
export function stateTransferUsesPermalink(permalinkBaseUrl = '') {
  return String(permalinkBaseUrl).trim().length > 0;
}

export function stateTransferValue(params, permalinkBaseUrl = '') {
  const serialized = typeof params === 'string' ? params : new URLSearchParams(params).toString();
  const tail = `#${serialized}`;
  return stateTransferUsesPermalink(permalinkBaseUrl)
    ? `${String(permalinkBaseUrl).replace(/#.*$/, '')}${tail}`
    : tail;
}

export function extractStateTransferParams(value, { isValidRover } = {}) {
  const source = String(value || '').trim();
  if (!source || typeof isValidRover !== 'function') return null;

  let tail = source;
  try {
    const parsed = new URL(source);
    tail = parsed.hash || parsed.search;
  } catch {
    const hashIndex = source.indexOf('#');
    if (hashIndex >= 0) tail = source.slice(hashIndex);
  }

  const params = new URLSearchParams(tail.trim().replace(/^[#?]/, ''));
  const rover = params.get('rover');
  const sol = Number(params.get('sol'));
  return isValidRover(rover) && Number.isInteger(sol) && sol >= 1 ? params : null;
}
