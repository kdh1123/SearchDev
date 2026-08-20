const trackingKeys = /^(utm_.+|fbclid|gclid)$/i;

export function normalizeUrl(raw: string, base?: string): string | null {
  try {
    const url = new URL(raw, base);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    url.hash = '';
    const sorted = [...url.searchParams.entries()]
      .filter(([key]) => !trackingKeys.test(key))
      .sort(([left], [right]) => left.localeCompare(right));
    url.search = '';
    for (const [key, value] of sorted) url.searchParams.append(key, value);
    if (url.pathname !== '/') url.pathname = url.pathname.replace(/\/+$/, '');
    return url.toString();
  } catch {
    return null;
  }
}

const destructiveTerms =
  /(?:^|[-_/.\s])(logout|signout|delete|remove|destroy|unsubscribe|checkout|purchase|payment|reset|revoke)(?:$|[-_/?#=&\s])/i;
const destructiveKoreanTerms = /삭제|탈퇴|결제|구매|로그아웃|해지|취소|주문|승인/;

export function isDangerousNavigation(raw: string, context = ''): boolean {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    /* retain malformed input */
  }
  const candidate = `${decoded} ${context}`;
  return destructiveTerms.test(candidate) || destructiveKoreanTerms.test(candidate);
}

export function sameOrigin(raw: string, origin: string): boolean {
  try {
    return new URL(raw, origin).origin === origin;
  } catch {
    return false;
  }
}
