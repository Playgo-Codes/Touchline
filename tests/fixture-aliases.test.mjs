import test from 'node:test';
import assert from 'node:assert/strict';
import {corroborateFixture} from '../src/fixture-corroboration.mjs';
const rows=[['Serie A','Lecce','Atalanta','US Lecce','Atalanta BC','17:30'],['Serie A','Cagliari','AC Milan','Cagliari Calcio','AC Milan','19:45'],['La Liga','Espanyol','Getafe','RCD Espanyol de Barcelona','Getafe CF','20:00'],['Primeira Liga','Benfica','FC Famalicao','Sport Lisboa e Benfica','FC Famalicão','20:15'],['Primeira Liga','Casa Pia','Braga','Casa Pia AC','Sporting Clube de Braga','20:15']];
const now=Date.parse('2026-11-30T14:53:00Z');
for(const [league,home,away,h,a,time] of rows)test('corroborates '+home+' vs '+away,()=>{const kickoff='2026-11-30T'+time+':00Z';const match={league,home,away,kickoff};const secondary={source:'football-data.org',retrievedAt:new Date(now).toISOString(),games:[{league,home:h,away:a,kickoff,status:'upcoming'}]};assert.equal(corroborateFixture(match,secondary,{now}).state,'corroborated');assert.equal(corroborateFixture({...match,kickoff:'2026-11-30T23:00:00Z'},secondary,{now}).state,'conflict');});
