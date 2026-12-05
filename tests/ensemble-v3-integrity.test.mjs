import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StrengthBook} from '../src/strength-engine.mjs';

const fixture={date:'2025-01-01',league:'Test League',home:'Alpha',away:'Beta',homeGoals:2,awayGoals:1};

test('league total goals equals home plus away rates',()=>{
 const book=new StrengthBook();
 book.add(fixture);
 const s=book.snapshot('2025-01-02');
 assert.equal(s.leagueTotalGoals,3);
});

test('duplicate fixtures do not change ratings or sample count',()=>{
 const book=new StrengthBook();
 book.add(fixture);
 const before=book.snapshot('2025-01-02');
 book.add({...fixture});
 const after=book.snapshot('2025-01-02');
 assert.equal(after.matches,1);
 assert.deepEqual(after.team('alpha'),before.team('alpha'));
});

test('snapshot rejects same-time and earlier evidence cutoffs',()=>{
 const book=new StrengthBook();
 book.add(fixture);
 assert.equal(book.snapshot('2025-01-01'),null);
 assert.equal(book.snapshot('2024-12-31'),null);
 assert.ok(book.snapshot('2025-01-02'));
});

test('out-of-order and invalid fixtures do not change history',()=>{
 const book=new StrengthBook();
 book.add(fixture);
 book.add({...fixture,date:'2024-12-31'});
 book.add({...fixture,date:'2025-01-02',homeGoals:-1});
 assert.equal(book.snapshot('2025-01-03').matches,1);
});
