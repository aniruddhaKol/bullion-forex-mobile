const fs=require('fs'),vm=require('vm'),assert=require('assert');
const logic=fs.readFileSync(__dirname+'/../android/assets/logic.js','utf8'),app=fs.readFileSync(__dirname+'/../android/assets/app.js','utf8');
const ok={v:1,status:'partial',rates:{gold:{value:129053,date:'2026-12-07',session:'AM',source:'IBJA'},silver:{value:15760,date:'2026-12-08',session:'PM',source:'IBJA'},platinum:{value:44012.5,source:'INTL'},usd:{value:92.73,date:'2026-12-07'},eur:{value:100.75},gbp:null},errors:[{rate:'forex',code:'E401'}]};
const c=vm.createContext({});vm.runInContext(logic,c);
assert.equal(c.indian(129053),'1,29,053');assert.equal(c.indian(15760),'15,760');
assert.equal(c.rateValue(ok,'gbp'),null);assert.equal(c.errorCode(ok,'gbp'),'E401');assert.equal(c.errorCode(ok,'gold'),null);
assert.equal(c.international(ok,'platinum'),true);assert.equal(c.validResponse({v:2,rates:{}}),false);
const nodes=new Map();function node(id){if(!nodes.has(id))nodes.set(id,{textContent:'',clientWidth:400,style:{},attrs:{},setAttribute(k,v){this.attrs[k]=v},classList:{add(){},remove(){},toggle(){}},querySelector(s){return node(id+s)},addEventListener(){}});return nodes.get(id)}
function run(reply,saved='{}'){const toasts=[],calls=[];const ui=vm.createContext({Date,console,Map,Set,Number,Promise,setTimeout,clearTimeout,setInterval:()=>1,Image:class{},ResizeObserver:class{observe(){}},document:{body:node('body'),getElementById:node,querySelectorAll:()=>[],addEventListener(){}},getComputedStyle:()=>({columnGap:'0'}),AndroidRates:{savedRates:()=>saved,toast:m=>toasts.push(m),fetch(id){calls.push(id);setTimeout(()=>ui.rateResponse(id,reply),0)}}});ui.window=ui;nodes.clear();vm.runInContext(logic+app,ui);return{ui,toasts,calls}}
(async()=>{
 let t=run({body:{...ok,receivedAt:Date.now()}});await new Promise(r=>setTimeout(r,1300));
 assert.equal(t.calls.length,1);assert.equal(node('gold.amount').textContent,'1,29,053');assert.equal(node('platinum.rupee').textContent,'≈₹');assert.equal(node('gbp').textContent,'E401');assert.equal(node('usd').textContent,'92.73');assert.ok(node('updated').textContent.startsWith('Last updated '));
 t=run({error:'E901'},JSON.stringify({...ok,receivedAt:Date.now()-25*60*60*1000}));await new Promise(r=>setTimeout(r,1300));
 assert.equal(node('gold.amount').textContent,'1,29,053');assert.equal(vm.runInContext('clientError',t.ui),'E901');
 await vm.runInContext('refresh(true)',t.ui);assert.ok(t.toasts.at(-1).includes('E901'));assert.ok(node('updated').textContent.startsWith('Offline (E901) · last updated '));
 t=run({body:ok},JSON.stringify({...ok,receivedAt:Date.now()}));await new Promise(r=>setTimeout(r,1300));assert.equal(t.calls.length,0);
 t=run({body:ok},JSON.stringify({...ok,receivedAt:Date.now()-23*60*60*1000}));await new Promise(r=>setTimeout(r,1300));assert.equal(t.calls.length,0,'Under 24 h: no automatic reload');
 vm.runInContext('refreshIfStale()',t.ui);await new Promise(r=>setTimeout(r,50));assert.equal(t.calls.length,0,'Returning to the app under 24 h: no reload');
 await vm.runInContext('refresh(true)',t.ui);assert.equal(t.calls.length,1,'Pull down always reloads');
 console.log('PASS: formatting, error codes per rate, INTL platinum marker, offline keeps saved rates, under-24 h cache skips automatic fetch, pull always reloads, updated/offline line.');
})().catch(e=>{console.error(e);process.exitCode=1});
