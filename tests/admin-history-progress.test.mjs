import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {adminHistoryProgressScript} from '../src/admin-history-progress.mjs';

test('admin page attaches authenticated historical and shadow progress panels',async()=>{
 const service=await readFile(new URL('../src/service.mjs',import.meta.url),'utf8');
 assert.match(service,/adminPage\.replace\('<\/body>',adminHistoryProgressScript\+'<\/body>'\)/);
 assert.match(adminHistoryProgressScript,/Historical collection progress/);
 assert.match(adminHistoryProgressScript,/fetch\('\/history-health'/);
 assert.match(adminHistoryProgressScript,/fetch\('\/agent-health'/);
 assert.match(adminHistoryProgressScript,/Chronological competition model validation/);
 assert.match(adminHistoryProgressScript,/fetch\('\/shadow-model-health'/);
 assert.match(adminHistoryProgressScript,/Throughput \(dates\/day\)/);
 assert.match(adminHistoryProgressScript,/CPU time/);
 assert.match(adminHistoryProgressScript,/empty responses are provisional/);
});
