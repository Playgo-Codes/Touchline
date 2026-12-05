import test from 'node:test';
import assert from 'node:assert/strict';
import {clubHonours,uefaHonours} from '../src/club-honours.mjs';
test('catalogue has unique club names and positive integer title counts',()=>{
 assert.equal(new Set(uefaHonours.map(x=>x.club.toLowerCase())).size,uefaHonours.length);
 for(const x of uefaHonours)assert.ok(Number.isInteger(x.titles)&&x.titles>0);
});
test('known clubs and aliases resolve to the same catalogue entry',()=>{
 assert.equal(clubHonours('Real Madrid')[0].titles,15);
 assert.deepEqual(clubHonours('Bayern München'),clubHonours('Bayern Munich'));
 assert.deepEqual(clubHonours('Internazionale'),clubHonours('Inter Milan'));
});
test('unknown clubs do not imply zero trophies',()=>{
 assert.deepEqual(clubHonours('Unknown Club'),[]);
 assert.deepEqual(clubHonours(null),[]);
});
test('each returned honour includes source and cutoff',()=>{
 for(const x of uefaHonours){const h=clubHonours(x.club)[0];assert.ok(h.source.startsWith('https://www.uefa.com/'));assert.ok(Number.isFinite(Date.parse(h.asOf)));}
});
