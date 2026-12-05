import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInstrumentEvent,reduceInstrumentEvents,instrumentFrame} from '../src/instrument-events.mjs';
const event={matchId:'m1',id:'e1',kind:'goal',revision:0,timestamp:1000,side:'home'};
test('rejects wrong match and unknown event',()=>{assert.equal(normalizeInstrumentEvent(event,'m2'),null);assert.equal(normalizeInstrumentEvent({...event,kind:'fake'},'m1'),null)});
test('deduplicates and applies VAR withdrawal',()=>{const rows=reduceInstrumentEvents([event],[event,{...event,revision:1,withdrawn:true}],'m1');assert.equal(rows.length,1);assert.equal(instrumentFrame(rows,{now:2000,observedAt:2000}).mode,'basic')});
test('stale data cannot animate',()=>assert.equal(instrumentFrame([event],{now:100000,observedAt:1000}).mode,'stale'));
test('coordinates are optional and validated',()=>{const rows=reduceInstrumentEvents([], [{...event,from:{x:10,y:20},to:{x:90,y:50}}],'m1');assert.equal(instrumentFrame(rows,{now:2000,observedAt:2000}).mode,'coordinates');assert.equal(normalizeInstrumentEvent({...event,from:{x:101,y:0}},'m1').from,null)});
test('older revision cannot replace correction',()=>assert.equal(reduceInstrumentEvents([{...event,revision:2,withdrawn:true}],[event],'m1')[0].withdrawn,true));
