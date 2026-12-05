import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {discoveryStateLabel,discoveryStateTone,discoverySummaryMetrics,discoveryConfederationRows,discoveryEvidenceLine,discoveryReadinessLine,discoveryPopulationLabel} from '../src/discovery-views.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const read=name=>readFileSync(join(here,'..','src',name),'utf8');

test('discovery states get honest labels and tones',()=>{
 assert.equal(discoveryStateLabel('insufficient-evidence'),'Insufficient evidence');
 assert.equal(discoveryStateLabel('provider-unavailable'),'Provider unavailable');
 assert.equal(discoveryStateLabel('active'),'Active');
 assert.equal(discoveryStateLabel('nonsense'),'nonsense');
 assert.equal(discoveryStateTone('active'),'good');
 assert.equal(discoveryStateTone('collecting'),'working');
 assert.equal(discoveryStateTone('insufficient-evidence'),'warn');
 assert.equal(discoveryStateTone('provider-unavailable'),'bad');
 assert.equal(discoveryStateTone('discovered'),'neutral');
});

test('summary metrics quantify the discovery pipeline',()=>{
 const model={competitions:131,countries:82,dataAvailable:12,validated:0,active:0,byState:{'insufficient-evidence':5,'provider-unavailable':9},byConfederation:{UEFA:42,CAF:24,AFC:12}};
 const metrics=discoverySummaryMetrics(model);
 assert.deepEqual(metrics.map(m=>m.label),['Competitions discovered','Countries','Data available','Awaiting evidence','Validated','Active predictions']);
 assert.deepEqual(metrics.map(m=>m.value),[131,82,12,14,0,0]);
 assert.deepEqual(metrics.map(m=>m.value),[131,82,12,14,0,0]);
 assert.deepEqual(discoverySummaryMetrics(null),[]);
 const confs=discoveryConfederationRows(model);
 assert.deepEqual(confs.map(c=>c.confederation),['UEFA','CAF','AFC']);
 assert.equal(confs[0].competitions,42);
 assert.deepEqual(discoveryConfederationRows(null),[]);
});

test('evidence and readiness lines explain each competition',()=>{
 assert.equal(discoveryEvidenceLine({evidence:{}}),'No collected evidence yet');
 assert.equal(discoveryEvidenceLine({evidence:{historicalMatchCount:36,teamCount:18,fixtureCount:1}}),'36 matches · 18 teams · 1 probed fixtures');
 assert.equal(discoveryEvidenceLine(null),'No collected evidence yet');
 assert.match(discoveryReadinessLine({state:'active'}),/recommendations remain separately gated/);
 assert.match(discoveryReadinessLine({state:'verified'}),/operator promotion/);
 assert.match(discoveryReadinessLine({state:'researching'}),/next slots/);
 assert.match(discoveryReadinessLine({state:'provider-unavailable'}),/carries no data/);
 assert.match(discoveryReadinessLine({state:'insufficient-evidence'}),/rechecked weekly/);
 assert.equal(discoveryReadinessLine(null),'');
 assert.equal(discoveryPopulationLabel('men-senior'),'Men · Senior');
 assert.equal(discoveryPopulationLabel('women-u21'),'Women · Under-21');
});

test('the dashboard and build wire the discovery page into the bundle',()=>{
 const build=read('build.mjs');
 assert.ok(build.includes("'discovery-views.mjs'"),'build.mjs must inline the discovery views');
 const js=read('dashboard.js');
 assert.ok(js.includes('function renderDiscover('),'the dashboard must render the discovery page');
 assert.ok(js.includes("fetch('/competitions?'"),'the discovery page reads the registry');
 assert.ok(js.includes("fetch('/discovery-health'"),'the discovery page reads the agent health');
 assert.ok(js.includes("location.hash==='#discover'"),'the router must dispatch #discover');
 assert.ok(js.includes("'Global Discovery'"),'the agents page lists the discovery agent');
 const html=read('page.html');
 assert.ok(html.includes('href="#discover"'),'the nav must link to the discovery page');
 const css=read('style.css');
 assert.ok(css.includes('.discovery-state.state-insufficient-evidence'),'state pills must be styled');
 assert.ok(css.includes('.discovery-conf{'),'confederation chips must be styled');
});
