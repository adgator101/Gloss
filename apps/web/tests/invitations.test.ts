import { distinguish } from '../src/friends/labels.ts';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { friendName, socialAction } from '@gloss/core/social';
import { parseInvite } from '../src/friends/invite.ts';

const site = 'https://gloss.example.test';
const key = '7e6658bc-ffdd-4c63-8eca-f50816db85f9';
const link = site + '/friends#invite=' + key;

it('previews only complete invitation links belonging to this Gloss website', () => {
  assert.equal(parseInvite(link, site), key);
  assert.equal(parseInvite(site + '/friends#invite=old_name', site), 'old_name');
  for (const value of [
    key,
    'old_name',
    '@old_name',
    site + '/friends?invite=' + key,
    site + '/other#invite=' + key,
    site + '/friends?extra=1#invite=' + key,
    link + '&extra=1',
    link + '/',
    link.replace(site, site + '.example.org'),
    link.replace('https:', 'http:'),
    link.replace('https://', 'https://user@'),
    site + '/friends#invite=../../other',
    site + '/friends#invite=some@example.com',
    site + '/friends#invite=' + key.replace('4c63', '5c63'),
  ]) {
    assert.equal(parseInvite(value, site), '', value);
  }
});

it('uses the account name or a stable fallback without showing email, controls or owner IDs', () => {
  assert.equal(friendName(key, '  Marie Robinson '), 'Marie Robinson');
  assert.equal(friendName(key, 'सुमन'), 'सुमन');
  const fallback = friendName(key);
  assert.match(fallback, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  for (const value of [
    '',
    '  ',
    'name@example.test',
    'unsafe\u202eabc',
    'A'.repeat(41),
    'Name\nline',
  ])
    assert.equal(friendName(key, value), fallback);
  assert.ok(socialAction.safeParse({ action: 'link', name: fallback }).success);
});

it('never accepts a client-supplied handle, replacement link, lookup key or discovery address', () => {
  for (const input of [
    { action: 'join', handle: 'person' },
    { action: 'link', name: 'Nick', token: key },
    { action: 'invite', name: 'Nick', key: 'a'.repeat(64) },
    { action: 'discovery', name: 'Nick', enabled: true, email: 'another@example.com' },
    { action: 'name', name: 'nick@example.com' },
  ])
    assert.equal(socialAction.safeParse(input).success, false);
});

it('distinguishes identical recipient names without changing the saved names or revealing account IDs', () => {
  const people = [
    { name: 'Ash', id: 'f375bd62' },
    { name: 'ASH', id: '45bda644' },
    { name: 'Juniper', id: '99aff099' },
  ];
  assert.deepEqual(
    distinguish(people).map((p) => p.name),
    ['Ash · F375BD', 'ASH · 45BDA6', 'Juniper'],
  );
  assert.equal(people[0].name, 'Ash');
});
