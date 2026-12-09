interface WallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getWallParts(epochMs: number, timeZone: string): WallParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(new Date(epochMs));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  return {
    year: map.year!,
    month: map.month!,
    day: map.day!,
    hour: map.hour === 24 ? 0 : map.hour!,
    minute: map.minute!,
    second: map.second!,
  };
}

function partsMatch(a: WallParts, target: WallParts): boolean {
  return (
    a.year === target.year &&
    a.month === target.month &&
    a.day === target.day &&
    a.hour === target.hour &&
    a.minute === target.minute
  );
}

/**
 * Converts a wall-clock datetime (`YYYY-MM-DDTHH:mm`) interpreted strictly inside the selected
 * IANA timezone into an ISO-8601 UTC string. Rejects nonexistent DST spring-forward times cleanly.
 */
export function zonedWallTimeToUtcIso(wallDateTimeLocal: string, timeZone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(wallDateTimeLocal.trim());
  if (!match) {
    throw new Error('Scheduled time must follow YYYY-MM-DDTHH:mm format');
  }

  // Validate IANA timezone identifier
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
  } catch {
    throw new Error(`Invalid IANA timezone: '${timeZone}'`);
  }

  const target: WallParts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: match[6] ? Number(match[6]) : 0,
  };

  const targetUtcAsIfUtc = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute,
    target.second
  );

  // Two-step fixed-point iteration resolves offset differences including DST shifts
  let candidate = targetUtcAsIfUtc;
  for (let i = 0; i < 3; i += 1) {
    const observed = getWallParts(candidate, timeZone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second
    );
    const delta = targetUtcAsIfUtc - observedAsUtc;
    candidate += delta;
    if (delta === 0) break;
  }

  const verified = getWallParts(candidate, timeZone);
  if (!partsMatch(verified, target)) {
    throw new Error(
      `Local time '${wallDateTimeLocal}' does not exist in '${timeZone}' (skipped by daylight saving transition).`
    );
  }

  // Prefer earlier wall-clock occurrence deterministically on fall-back ambiguous DST hours
  const earlierCandidate = candidate - 60 * 60 * 1000;
  if (partsMatch(getWallParts(earlierCandidate, timeZone), target)) {
    return new Date(earlierCandidate).toISOString();
  }

  return new Date(candidate).toISOString();
}

/**
 * Formats a UTC ISO timestamp (or Date) into `YYYY-MM-DDTHH:mm` in the specified IANA timezone.
 */
export function utcIsoToWallInput(utcInput: string | Date, timeZone: string): string {
  const date = typeof utcInput === 'string' ? new Date(utcInput) : utcInput;
  const p = getWallParts(date.getTime(), timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Formats a UTC ISO timestamp clearly in the target IANA timezone with short TZ abbreviation.
 */
export function formatInTimezone(utcIso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(utcIso));
  } catch {
    return new Date(utcIso).toISOString();
  }
}
