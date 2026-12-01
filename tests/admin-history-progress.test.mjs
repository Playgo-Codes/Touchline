import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/service.mjs';

test('admin agent page exposes authenticated historical collection telemetry',async()=>{
 const secret='test-report-secret-with-sufficient-length';
 const response=await worker.handleRequest(new Request('https://touchline.test/admin',{headers:{Authorization:'Bearer '+secret}}),{ADMIN_REPORT_SECRET:secret});
 assert.equal(response.status,200);
 const html=await response.text();
 assert.match(html,/Historical collection progress/);
 assert.match(html,/fetch\('\/history-health'/);
 assert.match(html,/fetch\('\/agent-health'/);
 assert.match(html,/Chronological competition model validation/);
 assert.match(html,/fetch\('\/shadow-model-health'/);
 assert.match(html,/Throughput \(dates\/day\)/);
 assert.match(html,/CPU time/);
 assert.match(html,/empty responses are provisional/);
});
