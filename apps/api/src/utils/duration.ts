const UNITS: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** Parses "900", "15m", "7d" (same format as JWT_*_TTL) into milliseconds. */
export function durationToMs(value: string): number {
  const match = /^(\d+)\s*([smhd]?)$/.exec(value.trim());
  if (!match) throw new Error(`Invalid duration "${value}" (use e.g. 15m, 12h, 7d)`);
  const [, amount, unit] = match;
  return Number(amount) * (unit ? UNITS[unit]! : 1_000);
}
