export const DEFAULT_COUNTRY_CODE = '+251';

/**
 * Ensures a phone number starts with a '+' country code (defaults to +251).
 * Converts leading "00" to "+" and leading local "0" (e.g. 0911...) to "+251911...".
 */
export function ensureCountryCode(
  value: string | null | undefined,
  countryCode: string = DEFAULT_COUNTRY_CODE,
): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return countryCode;
  }
  if (trimmed.startsWith('+')) {
    return trimmed;
  }
  if (trimmed.startsWith('00')) {
    return `+${trimmed.slice(2)}`;
  }
  const codeDigits = countryCode.replace(/\D/g, '');
  if (trimmed.startsWith('0')) {
    return `${countryCode}${trimmed.replace(/^0+/, '')}`;
  }
  if (codeDigits && trimmed.startsWith(codeDigits) && trimmed.length > codeDigits.length) {
    return `+${trimmed}`;
  }
  return `${countryCode}${trimmed}`;
}

/**
 * Normalizes an optional phone value on form submit: returns '' when no subscriber
 * digits were entered beyond the bare country code, otherwise ensures '+' prefix.
 */
export function normalizePhoneForSubmit(
  value: string | null | undefined,
  countryCode: string = DEFAULT_COUNTRY_CODE,
): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  const normalized = ensureCountryCode(trimmed, countryCode);
  const digits = normalized.replace(/\D/g, '');
  const codeDigits = countryCode.replace(/\D/g, '');
  if (!digits || digits === codeDigits) {
    return '';
  }
  return normalized;
}
