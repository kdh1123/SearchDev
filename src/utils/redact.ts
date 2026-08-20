const sensitiveName =
  /authorization|(?:^|[-_])auth(?:$|[-_])|cookie|token|secret|password|passwd|api[-_]?key|access[-_]?key|session|bearer|jwt|saml|assertion|credential/i;
const jwt = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?\b/g;
const bearer = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const secretAssignment =
  /(token|secret|password|passwd|api[-_]?key|authorization)(\s*[:=]\s*['"])[^'"]+(['"])/gi;

export function redactValue(value: string): string {
  if (!value) return value;
  return value
    .replace(jwt, '<redacted-jwt>')
    .replace(bearer, 'Bearer <redacted>')
    .replace(secretAssignment, '$1$2<redacted>$3');
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      sensitiveName.test(key) ? '<redacted>' : redactValue(value),
    ]),
  );
}

export function redactUrl(raw: string): string {
  try {
    const url = new URL(raw);
    for (const key of [...url.searchParams.keys()]) {
      if (sensitiveName.test(key)) url.searchParams.set(key, '<redacted>');
    }
    return url.toString();
  } catch {
    return redactValue(raw);
  }
}

export function looksSensitiveName(name: string): boolean {
  return sensitiveName.test(name);
}

export function previewValue(value: string): string {
  return `<redacted:${value.length} chars>`;
}
