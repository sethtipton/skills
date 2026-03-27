function partsFor(timeZone: string, value = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  return Object.fromEntries(
    formatter
      .formatToParts(value)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>;
}

export function dateStampInTimeZone(timeZone: string, value = new Date()) {
  const parts = partsFor(timeZone, value);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function formatDateTimeInTimeZone(timeZone: string, value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(date);
}

export function resolveDateStamp(timeZone: string) {
  const equalsArg = process.argv.find((arg) => arg.startsWith('--date='));
  if (equalsArg) {
    return equalsArg.slice('--date='.length);
  }

  const index = process.argv.indexOf('--date');
  if (index !== -1) {
    const nextValue = process.argv[index + 1];
    if (nextValue) {
      return nextValue;
    }
  }

  return dateStampInTimeZone(timeZone);
}
