import assert from 'node:assert/strict';

// Canonical match status enum produced by parseLive/mergeLive.
export const MATCH_STATUSES=['upcoming','live','finished','postponed','cancelled','suspended','unknown'];

/**
 * Assert that a match object has the shape the rest of the system assumes.
 * Reuse this in every match test instead of ad-hoc shape checks.
 * @param {object} m - match object
 */
export function assertMatchShape(m){
  assert.ok(typeof m==='object'&&m!==null,'match must be an object');
  assert.ok(typeof m.league==='string'&&m.league,'m.league required (string)');
  assert.ok(typeof m.home==='string'&&m.home,'m.home required (string)');
  assert.ok(typeof m.away==='string'&&m.away,'m.away required (string)');
  assert.ok(Number.isFinite(Date.parse(m.kickoff)),'m.kickoff must be a parseable ISO date');
  assert.ok(MATCH_STATUSES.includes(m.status),`m.status must be one of ${MATCH_STATUSES.join('|')} (got ${m.status})`);
  if(['live','finished'].includes(m.status)){
    assert.ok(Array.isArray(m.score)&&m.score.length===2&&m.score.every(n=>Number.isInteger(n)&&n>=0),'live/finished must carry an integer score [home,away]');
  }else{
    assert.ok(m.score===undefined,'non-live/finished must not carry a score');
  }
  assert.ok(typeof m.providerId==='string'&&m.providerId,'m.providerId required (string)');
}
