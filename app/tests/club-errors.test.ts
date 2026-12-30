import test from 'node:test';
import assert from 'node:assert/strict';
import {clubError} from '../src/club-errors.ts';

test('Club refusals use only known messages and keep transport failures distinct',()=>{
 const reason='Finish your current chapter together before starting another book.';
 for(const message of [reason,
  'Choose a supported US city and state.',
  'Choose a supported city before listing this club.',
  'A lovely tie. Host, pick the next chapter.',
  'Pick one of the leading books.',
  'Pick two to four books and a future closing time.',
 ])assert.equal(clubError(400,message),message);
 assert.match(clubError(400,'Spill about the book, never personal information or the club.'),/Leave out friends’ names/);
 assert.match(clubError(400,'Update Bookish to leave a bookmark under your name.'),/^Update Bookish/);
 assert.match(clubError(403,null),/permission/);
 for(const status of [0,502,503,504])assert.match(clubError(status,null),/connection/);
 for(const text of [reason+' DETAIL: private','violates constraint',null,{}])
  assert.doesNotMatch(clubError(400,text),/private|constraint|connection|chapter/);
});
