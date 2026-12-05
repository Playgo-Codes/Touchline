import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 confirmationStatus, normalizeTitle, areDuplicates, dedupeArticles,
 searchArticles, enrichArticle, DEDUPE_WINDOW_HOURS,
} from '../src/news-intelligence.mjs';

const T='2026-12-05T10:00:00Z';
const art=(o={})=>({id:'a',category:'news',title:'Title',summary:'Summary',sourceName:'BBC',sourceUrl:'https://bbc.co.uk/x',publishedAt:T,...o});
const iso=(h)=>new Date(Date.parse(T)+h*3600000).toISOString();

// ── Review fix 1: negated / speculative headlines never become 'confirmed' ──
test('confirmationStatus: negated headline is never confirmed (uncertainty/negation wins)',()=>{
 // "club denies deal confirmed" — old logic returned 'confirmed' from the keyword.
 assert.notEqual(confirmationStatus({reliability:0.95,title:'Club denies deal confirmed',summary:''}),'confirmed');
 assert.equal(confirmationStatus({reliability:0.95,title:'Club denies deal confirmed',summary:''}),'reported');
 assert.equal(confirmationStatus({reliability:0.35,title:'Club denies deal confirmed',summary:''}),'rumor');
});
test('confirmationStatus: speculative headline is never confirmed',()=>{
 // "reportedly agrees deal" — old logic returned 'confirmed' (agrees deal + reliability>=0.9).
 assert.notEqual(confirmationStatus({reliability:0.95,title:'Star reportedly agrees deal with club',summary:''}),'confirmed');
 assert.equal(confirmationStatus({reliability:0.95,title:'Star reportedly agrees deal with club',summary:''}),'reported');
 assert.equal(confirmationStatus({reliability:0.35,title:'Star reportedly agrees deal with club',summary:''}),'rumor');
});
test('confirmationStatus: headline attribution remains reported without verified evidence',()=>{
 assert.equal(confirmationStatus({reliability:0.95,title:'Madrid announce Bellingham contract extension',summary:''}),'reported');
 assert.equal(confirmationStatus({reliability:0.95,title:'Club confirms signing of striker',summary:''}),'reported');
});
test('confirmationStatus: tentative signals (agrees terms / medical) are reported, not confirmed',()=>{
 assert.equal(confirmationStatus({reliability:0.95,title:'Striker agrees terms ahead of medical',summary:''}),'reported');
});

// ── Review fix 2: dedup time window + substring ratio guard ──
test('areDuplicates: stories published outside the time window are not duplicates (recurring fixtures)',()=>{
 const a=art({title:'Arsenal beat Chelsea 2-0 in Premier League',sourceName:'BBC',publishedAt:T});
 const b=art({title:'Arsenal beat Chelsea 2-0 in Premier League',sourceName:'Sky',publishedAt:iso(DEDUPE_WINDOW_HOURS+28)}); // 100h apart
 assert.equal(areDuplicates(a,b),false);
});
test('areDuplicates: substring match with a low length ratio does not collapse expanded/contradictory stories',()=>{
 // Same short stem, but the second has substantial extra content → different scope.
 const a=art({title:'Liverpool sign goalkeeper',sourceName:'BBC'});
 const b=art({title:'Liverpool sign goalkeeper and defender in double deal',sourceName:'Sky'});
 assert.equal(areDuplicates(a,b),false);
});
test('areDuplicates: substring match with a high ratio still collapses minor rewrites',()=>{
 const a=art({title:'Bellingham to Madrid confirmed',sourceName:'ESPN'});
 const b=art({title:'Transfer: Bellingham to Madrid confirmed',sourceName:'Sky'});
 assert.equal(areDuplicates(a,b),true);
});
test('dedupeArticles: distinguishes corroborated from syndicated and preserves provenance',()=>{
 // Same headline, DIFFERENT summaries from two publishers → independent corroboration.
 const corroborated=dedupeArticles([
  art({id:'1',title:'Madrid announce Bellingham deal',summary:'Real Madrid confirmed the signing on Tuesday.',sourceName:'BBC',sourceUrl:'https://bbc.co.uk/1'}),
  art({id:'2',title:'Madrid announce Bellingham deal',summary:'The Spanish club unveiled the midfielder at the Bernabeu.',sourceName:'Sky',sourceUrl:'https://sky.com/2'}),
 ]);
 assert.equal(corroborated.length,1);
 assert.equal(corroborated[0].corroboration,'multi-source');
 assert.equal(corroborated[0].sourceCount,2);
 assert.ok(Array.isArray(corroborated[0].provenance)&&corroborated[0].provenance.length===2);
 assert.equal(corroborated[0].provenance[0].sourceName,'BBC');
 // Same headline AND verbatim summary across publishers → syndicated wire copy.
 const syndicated=dedupeArticles([
  art({id:'3',title:'FIFA announces World Cup hosts',summary:'FIFA confirmed the host nations today.',sourceName:'Reuters',sourceUrl:'https://reut.rs/3'}),
  art({id:'4',title:'FIFA announces World Cup hosts',summary:'FIFA confirmed the host nations today.',sourceName:'AP',sourceUrl:'https://ap.org/4'}),
 ]);
 assert.equal(syndicated[0].corroboration,'syndicated');
});

// ── Review fix 3: normalizeTitle keeps non-Latin scripts and does not truncate ──
test('normalizeTitle: preserves non-Latin scripts (Cyrillic, Arabic) for global search/entity linking',()=>{
 assert.ok(normalizeTitle('Бавария Мюнхен').includes('бавария')); // Cyrillic preserved (lowercased)
 assert.ok(normalizeTitle('الهلال').length>0); // Arabic preserved
});
test('normalizeTitle: does not truncate long headlines (200-char cap removed)',()=>{
 const long='Team '.repeat(60)+'win'; // ~304 chars
 const n=normalizeTitle(long);
 assert.ok(n.length>200,'long headline must not be truncated to 200 chars');
});

// ── Review fix 4: searchArticles is pure and does not mutate input ──
test('searchArticles: does not attach _score to the input articles (pure contract)',()=>{
 const input=[
  art({id:'1',title:'Arsenal sign striker in record deal',summary:''}),
  art({id:'2',title:'Chelsea appoint new manager',summary:''}),
 ];
 searchArticles(input,{q:'arsenal sign striker'});
 assert.equal(input.some(a=>'_score' in a),false,'input articles must not be mutated');
 assert.equal(input[0].title,'Arsenal sign striker in record deal');
});

// ── Review fix 6: editorial-basis labeling ──
test('enrichArticle: labels reliability as editorial, not measured factual reliability',()=>{
 const e=enrichArticle({id:'1',category:'news',title:'Arsenal beat Chelsea',summary:'',sourceName:'BBC',sourceUrl:'https://bbc.co.uk/x',publishedAt:T},{feedId:'bbc'});
 assert.equal(e.sourceReliabilityBasis,'editorial');
 assert.match(e.sourceReliabilityNote,/editorial assessment/i);
 assert.match(e.sourceReliabilityNote,/not a measured/i);
});

// ── Review fix 7: injury news separated from confirmed availability / prediction inputs ──
test('enrichArticle: injury news is tagged and marked unconfirmed, separate from prediction inputs',()=>{
 const e=enrichArticle({id:'2',category:'news',title:'Star striker ruled out with hamstring injury',summary:'',sourceName:'BBC',sourceUrl:'https://bbc.co.uk/y',publishedAt:T},{feedId:'bbc'});
 assert.equal(e.injuryNews,true);
 assert.equal(e.availabilityStatus,'unconfirmed');
 assert.match(e.availabilityNote,/not confirmed player availability/i);
 assert.match(e.availabilityNote,/prediction input/i);
});
test('enrichArticle: non-injury news is not tagged as injury/availability',()=>{
 const e=enrichArticle({id:'3',category:'news',title:'Arsenal beat Chelsea 2-0',summary:'',sourceName:'BBC',sourceUrl:'https://bbc.co.uk/z',publishedAt:T},{feedId:'bbc'});
 assert.equal(e.injuryNews,undefined);
 assert.equal(e.availabilityStatus,undefined);
});


test('invalid publication dates prevent duplicate grouping',()=>{
 const a=art({title:'Arsenal beat Chelsea in derby',sourceName:'BBC',publishedAt:'invalid'});
 const b=art({title:a.title,sourceName:'Sky'});
 assert.equal(areDuplicates(a,b),false);
});
