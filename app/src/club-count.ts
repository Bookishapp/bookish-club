import type { Club } from './domain.ts';

export function clubCount(clubs: readonly Pick<Club, 'verified'>[]): string {
  const meetings = clubs.reduce((n, club) => club.verified === false ? n + 1 : n, 0);
  if (meetings === 1) return '1 public book club meeting from a calendar';
  if (meetings) return `${meetings.toLocaleString('en-US')} public book club meetings from calendars`;
  if (!clubs.length) return '0 clubs';
  if (clubs.length === 1) return '1 club on Bookish';
  return `${clubs.length.toLocaleString('en-US')} clubs on Bookish`;
}
