import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const here=dirname(fileURLToPath(import.meta.url));
const read=name=>readFileSync(join(here,'..','src',name),'utf8');

// Static-structure regression tests for the public dashboard. These verify the
// HTML/CSS/JS invariants that previously broke (match-detail dialog selector,
// sticky footer, touch targets, bold kickoff, dynamic role count) without
// requiring a browser or the build-generated bundle.

test('match-detail dialog has a unique id and is no longer selected via the bare dialog tag',()=>{
 const html=read('page.html');
 assert.ok(html.includes('id="matchDetail"'),'match-detail dialog must have id matchDetail');
 assert.ok(html.includes('id="settingsDialog"'),'settings dialog keeps its own id');
});

test('dashboard targets #matchDetail and never the bare dialog selector for match details',()=>{
 const js=read('dashboard.js');
 assert.ok(js.includes("$('#matchDetail')"),'dashboard must reference #matchDetail');
 assert.ok(!js.includes("$('dialog')"),'dashboard must not use the bare dialog selector');
});

test('agent role count is dynamic, not a hardcoded literal',()=>{
 const html=read('page.html');
 assert.ok(html.includes('id="roleCount"'),'role count span must have id roleCount');
 assert.ok(!html.includes('>17 roles<'),'hardcoded 17 roles literal must be removed');
 const js=read('dashboard.js');
 assert.ok(js.includes("$('#roleCount')"),'dashboard must set the role count dynamically');
});

test('sticky footer layout is declared in CSS',()=>{
 const css=read('style.css');
 assert.ok(/body\{[^}]*display:flex[^}]*flex-direction:column[^}]*min-height:100vh/.test(css),'body must be a flex column with min-height 100vh');
 assert.ok(/main\{[^}]*flex:1\s+0\s+auto/.test(css),'main must flex-grow to push the footer down');
 assert.ok(css.includes('.site-footer{'),'footer styles must live in a site-footer class');
});

test('kickoff times render bold via the kickoff class',()=>{
 const js=read('dashboard.js');
 assert.ok(js.includes('class="kickoff"'),'kickoff time must be wrapped in a kickoff element');
 const css=read('style.css');
 assert.ok(/\.kickoff\{[^}]*font-weight:700/.test(css),'.kickoff must be bold');
});

test('interactive controls meet the 44px touch-target minimum',()=>{
 const css=read('style.css');
 assert.ok(/min-height:44px/.test(css),'filter/analyse/input controls must be at least 44px');
});
