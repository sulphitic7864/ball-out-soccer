const STORAGE_KEY = 'ball-out-private-league-access';

export function getPrivateAccessTokens(): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    return Object.fromEntries(
      Object.entries(stored)
        .filter(
          ([leagueId, token]) =>
            leagueId.length <= 80 &&
            typeof token === 'string' &&
            /^[A-Za-z0-9_-]{32,100}$/.test(token)
        )
        .slice(-20)
    );
  } catch {
    return {};
  }
}

export function getPrivateAccessHeaders(): Record<string, string> | undefined {
  const tokens = Object.values(getPrivateAccessTokens()).join(',');
  return tokens ? { 'X-Private-League-Access': tokens } : undefined;
}

export function savePrivateAccessToken(leagueId: string, token: string): void {
  if (!leagueId || leagueId.length > 80 || !/^[A-Za-z0-9_-]{32,100}$/.test(token)) {
    throw new Error('The private invite service returned invalid access details.');
  }
  const tokens = getPrivateAccessTokens();
  tokens[leagueId] = token;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  } catch {
    throw new Error('Private access was granted, but this browser could not save it. Enable local storage and try again.');
  }
}
