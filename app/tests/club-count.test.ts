import assert from 'node:assert/strict';
import test from 'node:test';
import { clubCount } from '../src/club-count.ts';

const meeting = { verified: false };
const club = { verified: true };

test('All and Public calendars count only the matching calendar meetings', () => {
  const meetings = Array(2535).fill(meeting);
  const expected = '2,535 public book club meetings from calendars';
  assert.equal(clubCount([...meetings, ...Array(7).fill(club)]), expected);
  assert.equal(clubCount(meetings), expected);
  assert.equal(clubCount([club, meeting]), '1 public book club meeting from a calendar');
  assert.equal(clubCount([meeting]), '1 public book club meeting from a calendar');
  assert.equal(clubCount([meeting, meeting]), '2 public book club meetings from calendars');
});

test('On Bookish and searches with only Bookish matches count clubs', () => {
  assert.equal(clubCount(Array(7).fill(club)), '7 clubs on Bookish');
  assert.equal(clubCount([club]), '1 club on Bookish');
});

test('empty results keep the original count', () => {
  assert.equal(clubCount([]), '0 clubs');
});
