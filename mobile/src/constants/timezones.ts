/**
 * Curated IANA timezone options for the household timezone picker (UR #3).
 *
 * Deliberately a short, labeled list rather than Intl.supportedValuesOf
 * ('timeZone') — Hermes support for supportedValuesOf isn't guaranteed
 * across our binary floor, and a 400+ entry wheel is unusable without
 * search. The picker also surfaces the device-detected zone and the
 * household's current zone even when they aren't in this list, so no one
 * is ever locked out of their real timezone.
 */

export interface TimezoneOption {
  label: string;
  value: string;
}

export const TIMEZONE_OPTIONS: TimezoneOption[] = [
  // Bryson batch-2 #6: UTC leads the list, relabeled per his copy.
  { label: 'UTC (Auto-Detect)', value: 'UTC' },
  { label: 'Eastern (US)', value: 'America/New_York' },
  { label: 'Central (US)', value: 'America/Chicago' },
  { label: 'Mountain (US)', value: 'America/Denver' },
  { label: 'Arizona', value: 'America/Phoenix' },
  { label: 'Pacific (US)', value: 'America/Los_Angeles' },
  { label: 'Alaska', value: 'America/Anchorage' },
  { label: 'Hawaii', value: 'Pacific/Honolulu' },
  { label: 'Atlantic (Canada)', value: 'America/Halifax' },
  { label: 'Newfoundland', value: 'America/St_Johns' },
  { label: 'United Kingdom', value: 'Europe/London' },
  { label: 'Central Europe', value: 'Europe/Paris' },
  { label: 'Eastern Europe', value: 'Europe/Athens' },
  { label: 'India', value: 'Asia/Kolkata' },
  { label: 'China', value: 'Asia/Shanghai' },
  { label: 'Japan', value: 'Asia/Tokyo' },
  { label: 'Australia (Sydney)', value: 'Australia/Sydney' },
  { label: 'New Zealand', value: 'Pacific/Auckland' },
];

/** Friendly label for an IANA zone — falls back to the raw zone string. */
export function timezoneLabel(value: string): string {
  return TIMEZONE_OPTIONS.find(o => o.value === value)?.label ?? value;
}
