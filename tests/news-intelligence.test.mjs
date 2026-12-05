import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 SOURCE_RELIABILITY, DEFAULT_RELIABILITY, reliabilityOf, confirmationStatus,
 normalizeTitle, areDuplicates, dedupeArticles, linkEntities, classifyInjury,
 relevanceScore, searchArticles, trendingArticles, enrichArticle,
} from '../src/news-intelligence.mjs';

const art=(o={})=>({id:'a',category:'news',title:'Title',summary:'Summary',sourceName:'BBC',sourceUrl:'https://bbc.co.uk/x',publishedAt:new Date('2026-12-05T10:00:00Z').toISOString(),...o});

test('reliabilityOf returns official scores and a sane default',()=>{
 assert.equal(reliabilityOf('bbc'),0.95);
 assert.equal(reliabilityOf('fifa'),0.99);
 assert.equal(reliabilityOf('caughtoffside'),0.35);
 assert.equal(reliabilityOf('unknown-feed'),DEFAULT_RELIABILITY);
 assert.ok(reliabilityOf('uefa')>reliabilityOf('transfermarkt'));
});

test('confirmationStatus: headline confirmation verb remains reported',()=>{
 assert.equal(confirmationStatus({reliability:0.95,title:'Madrid announce Bellingham contract extension',summary:''}),'reported');
});
test('confirmationStatus: credible publisher, factual => reported',()=>{
 assert.equal(confirmationStatus({reliability:0.9,title:'Arsenal beat Chelsea 2-0 in Premier League',summary:''}),'reported');
});
test('confirmationStatus: rumour keyword from gossip outlet => rumor',()=>{
 assert.equal(confirmationStatus({reliability:0.35,title:'Man Utd eyeing surprise move for striker',summary:'reportedly'}),'rumor');
});
test('confirmationStatus: rumour keyword from a credible source stays reported, not rumor',()=>{
 assert.equal(confirmationStatus({reliability:0.9,title:'Liverpool reportedly monitoring winger',summary:''}),'reported');
});
test('confirmationStatus: low-reliability source without rumour words still degrades to rumor',()=>{
 assert.equal(confirmationStatus({reliability:0.35,title:'A club makes a move for a player',summary:''}),'rumor');
});

test('normalizeTitle folds accents, punctuation and case',()=>{
 assert.equal(normalizeTitle('Café à Lánç [Report]'),'cafe a lanc report');
 assert.equal(normalizeTitle('  Bayern   München  '),'bayern munchen');
 assert.equal(normalizeTitle(''), '');
});

test('areDuplicates: same publisher never collapses',()=>{
 assert.equal(areDuplicates(art({title:'Team win league',sourceName:'BBC'}),art({title:'Team win league',sourceName:'BBC'})),false);
});
test('areDuplicates: different publishers, same headline => true',()=>{
 assert.equal(areDuplicates(art({title:'Real Madrid sign striker in record deal',sourceName:'BBC'}),art({title:'Real Madrid sign striker in record deal',sourceName:'Sky'})),true);
});
test('areDuplicates: prefix rewrite from another publisher => true',()=>{
 assert.equal(areDuplicates(art({title:'Transfer: Bellingham to Madrid confirmed',sourceName:'Sky'}),art({title:'Bellingham to Madrid confirmed',sourceName:'ESPN'})),true);
});
test('areDuplicates: short titles do not collapse (avoid false positives)',()=>{
 assert.equal(areDuplicates(art({title:'Win',sourceName:'BBC'}),art({title:'Win',sourceName:'Sky'})),false);
});
test('areDuplicates: genuinely different stories => false',()=>{
 assert.equal(areDuplicates(art({title:'Liverpool sign a new goalkeeper today',sourceName:'BBC'}),art({title:'Arsenal beat Chelsea in London derby',sourceName:'Sky'})),false);
});

test('dedupeArticles collapses cross-source duplicates and keeps earliest',()=>{
 const list=[
  art({id:'1',title:'Real Madrid sign striker in record deal',sourceName:'Sky',sourceUrl:'https://sky/1',publishedAt:new Date('2026-12-05T09:00:00Z').toISOString()}),
  art({id:'2',title:'Real Madrid sign striker in record deal',sourceName:'BBC',sourceUrl:'https://bbc/2',publishedAt:new Date('2026-12-05T08:00:00Z').toISOString()}),
  art({id:'3',title:'Arsenal beat Chelsea in London derby',sourceName:'ESPN',sourceUrl:'https://espn/3',publishedAt:new Date('2026-12-05T10:00:00Z').toISOString()}),
 ];
 const out=dedupeArticles(list);
 assert.equal(out.length,2);
 const realStory=out.find(a=>a.title.startsWith('Real Madrid'));
 assert.equal(realStory.sourceCount,2);
 // alsoReportedBy lists the OTHER sources (canonical's own source excluded).
 assert.deepEqual(realStory.alsoReportedBy.sort(),['Sky']);
 // Canonical kept is the earliest (BBC at 08:00).
 assert.equal(realStory.sourceName,'BBC');
 assert.equal(realStory.storyGroupId>=0,true);
});

test('linkEntities matches known teams, accent-folded and word-boundary',()=>{
 const known=['Real Madrid','Arsenal','Bayern München','PSG','FC'];
 const rel=linkEntities('Arsenal beat Bayern München in Real Madrid clash',known);
 const names=rel.map(r=>r.name).sort();
 assert.deepEqual(names,['Arsenal','Bayern München','Real Madrid']);
 // Short tokens (<3) like 'FC' are skipped.
 assert.equal(rel.some(r=>r.name==='FC'),false);
});
test('linkEntities does not match substrings across word boundaries',()=>{
 const rel=linkEntities('Arsenal', ['senal']);
 assert.deepEqual(rel,[]);
});
test('linkEntities returns empty for no known teams',()=>{
 assert.deepEqual(linkEntities('Arsenal beat Chelsea',[]),[]);
});

test('classifyInjury flags injury/suspension text',()=>{
 assert.equal(classifyInjury('Star striker ruled out with hamstring injury',''),true);
 assert.equal(classifyInjury('Defender suspended after red card',''),true);
 assert.equal(classifyInjury('Midfielder returns from injury ahead of derby',''),true);
});
test('classifyInjury ignores unrelated headlines',()=>{
 assert.equal(classifyInjury('Arsenal beat Chelsea 2-0 in Premier League',''),false);
 assert.equal(classifyInjury('Transfer window opens in January',''),false);
});

test('relevanceScore ranks exact title > title substring > summary only',()=>{
 const a=art({title:'Arsenal beat Chelsea',summary:'London derby result'});
 assert.ok(relevanceScore(a,'Arsenal beat Chelsea')>relevanceScore(a,'Chelsea'));
 assert.ok(relevanceScore(a,'Chelsea')>0);
 assert.equal(relevanceScore(a,'zzzzz'),0);
});

test('searchArticles filters by tag/league and paginates',()=>{
 const list=Array.from({length:40},(_,i)=>art({id:String(i),title:`Story ${i} Arsenal`,tag:i%2?'transfers':'general',league:i%3?'Premier League':'La Liga',publishedAt:new Date(2026,11,5,10-i).toISOString()}));
 const page1=searchArticles(list,{tag:'transfers',page:1,limit:10});
 assert.equal(page1.articles.length,10);
 assert.ok(page1.total>10);
 assert.equal(page1.hasMore,true);
 assert.equal(page1.articles.every(a=>a.tag==='transfers'),true);
 const page2=searchArticles(list,{tag:'transfers',page:2,limit:10});
 assert.equal(page2.page,2);
 // No overlap between pages.
 assert.equal(page1.articles.some(a=>page2.articles.includes(a)),false);
});
test('searchArticles ranks by relevance when q present',()=>{
 const list=[
  art({id:'1',title:'Arsenal win',summary:'match'}),
  art({id:'2',title:'Chelsea lose to Arsenal in derby',summary:'arsenal'}),
  art({id:'3',title:'Unrelated',summary:'arsenal mentioned briefly'}),
 ];
 const res=searchArticles(list,{q:'arsenal',limit:10});
 assert.equal(res.total,3);
 // Mentioned in both title and summary (1.0) outranks title-only (0.7), which
 // outranks summary-only (0.3).
 assert.equal(res.articles[0].title,'Chelsea lose to Arsenal in derby');
 assert.equal(res.articles[1].title,'Arsenal win');
 assert.equal(res.articles[2].title,'Unrelated');
});
test('searchArticles filters by team via relatedTeams',()=>{
 const list=[
  art({id:'1',title:'Match preview',relatedTeams:[{name:'Arsenal'}]}),
  art({id:'2',title:'Other preview',relatedTeams:[{name:'Chelsea'}]}),
 ];
 const res=searchArticles(list,{team:'arsenal',limit:10});
 assert.equal(res.total,1);
 assert.equal(res.articles[0].relatedTeams[0].name,'Arsenal');
});

test('trendingArticles decays by age and weighs engagement',()=>{
 const now=Date.parse('2026-12-05T12:00:00Z');
 const list=[
  art({id:'old-hot',title:'old but hot',publishedAt:new Date('2026-12-05T04:00:00Z').toISOString()}),
  art({id:'new-cool',title:'new no engagement',publishedAt:new Date('2026-12-05T11:30:00Z').toISOString()}),
 ];
 const counts={ 'old-hot':{likes:50,comments:10}, 'new-cool':{likes:0,comments:0} };
 const top=trendingArticles(list,counts,now,5);
 assert.equal(top[0].id,'old-hot');
});

test('enrichArticle stamps reliability, confirmation and related teams',()=>{
 const e=enrichArticle(art({title:'Arsenal beat Chelsea in derby',summary:'London club result',feedId:'bbc'}),{feedId:'bbc',knownTeams:['Arsenal','Chelsea']});
 assert.equal(e.sourceReliability,0.95);
 assert.equal(e.confirmationStatus,'reported');
 assert.deepEqual(e.relatedTeams.map(r=>r.name).sort(),['Arsenal','Chelsea']);
});
test('enrichArticle is pure — does not mutate input',()=>{
 const a=art({title:'X'});
 const before={...a};
 enrichArticle(a,{feedId:'bbc',knownTeams:[]});
 assert.deepEqual(a,before);
});
