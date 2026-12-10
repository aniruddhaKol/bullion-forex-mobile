'use strict';
const $=id=>document.getElementById(id),STALE_MS=24*60*60*1000;
let rates=null,busy=false,clientError=null,peek=null,peekTimer,restoreTimer,requestId=0;
const pending=new Map();
window.rateResponse=(id,result)=>{const task=pending.get(id);if(!task)return;clearTimeout(task.timer);pending.delete(id);result.error?task.reject(new Error(result.error)):task.resolve(result.body)};
function bridge(call){return new Promise((resolve,reject)=>{const id=++requestId;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('E901'))},45000);pending.set(id,{resolve,reject,timer});try{call(id)}catch(error){clearTimeout(timer);pending.delete(id);reject(new Error('E902'))}})}
function fetchRates(){return bridge(id=>AndroidRates.fetch(id))}
function fit(){document.querySelectorAll('.metal').forEach(el=>{let size=$('dashboard').clientWidth*30/432;el.style.fontSize=size+'px';const width=()=>el.querySelector('.rupee').getBoundingClientRect().width+el.querySelector('.amount').getBoundingClientRect().width+parseFloat(getComputedStyle(el).columnGap);while(width()>el.clientWidth-1&&size>8){size-=.5;el.style.fontSize=size+'px'}});document.querySelectorAll('.fx').forEach(el=>{let size=$('dashboard').clientWidth*30/432;el.style.fontSize=size+'px';while(el.scrollWidth>el.clientWidth+1&&size>12){size-=.5;el.style.fontSize=size+'px'}})}
function toast(message){if(typeof AndroidRates!=='undefined'&&typeof AndroidRates.toast==='function')AndroidRates.toast(message)}
function shown(key){const v=rateValue(rates,key);return v===null?(errorCode(rates,key)||clientError||'--'):FX_KEYS.includes(key)?v.toFixed(2):indian(v)}
function draw(){METAL_KEYS.forEach(key=>{const ok=rateValue(rates,key)!==null;$(key).querySelector('.amount').textContent=shown(key);$(key).querySelector('.rupee').textContent=ok?(international(rates,key)?'≈₹':'₹'):'';$(key).setAttribute('aria-description',ok&&international(rates,key)?'International estimate':'')});FX_KEYS.forEach(key=>$(key).textContent=shown(key));updatedText();fit();clock()}
function updatedText(){const when=longStamp(rates&&rates.receivedAt),el=$('updated');el.classList.toggle('error',!!clientError);el.textContent=busy?'Updating…':clientError?'Offline ('+clientError+')'+(when?' · last updated '+when:''):when?'Last updated '+when:'Pull down to load rates'}
function smoke(on){document.body.classList.toggle('smoking',on)}
const months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
function codes(){const list=errorCodes(rates);if(clientError&&!list.includes(clientError))list.unshift(clientError);return list}
function clock(){const d=new Date(),pad=n=>String(n).padStart(2,'0');$('time').textContent=pad(d.getHours())+':'+pad(d.getMinutes());const errs=codes();$('date').classList.toggle('error',!peek&&!busy&&errs.length>0&&d.getSeconds()%6>=3);$('date').textContent=peek||(busy?'REFRESHING':errs.length&&d.getSeconds()%6>=3?'ERR '+errs.slice(0,2).join(' '):['SUN','MON','TUE','WED','THU','FRI','SAT'][d.getDay()]+' · '+pad(d.getDate())+' '+months[d.getMonth()])}
function peekText(key,label){const rate=validResponse(rates)&&rates.rates[key];if(!rate||!/^\d{4}-\d{2}-\d{2}$/.test(rate.date||''))return label+' --';const [,m,day]=rate.date.split('-');return label+' '+day+' '+months[Number(m)-1]+(rate.session?' '+rate.session:'')}
function showUpdates(){clearTimeout(peekTimer);clearTimeout(restoreTimer);peek=peekText('gold','MET');clock();peekTimer=setTimeout(()=>{peek=peekText('usd','FX');clock()},3000);restoreTimer=setTimeout(()=>{peek=null;clock()},6000)}
async function refresh(showToast=false){
 if(busy)return;
 const started=Date.now();busy=true;$('dashboard').classList.add('busy');smoke(true);$('pull').classList.add('spin');updatedText();clock();
 try{const body=await fetchRates();if(!validResponse(body))throw new Error('E902');rates=body;clientError=null;const errs=codes();if(showToast&&errs.length)toast('Some rates unavailable: '+errs.join(', '))}
 catch(error){clientError=/^E\d{3}$/.test(error.message)?error.message:'E902';if(showToast)toast('Rates unavailable ('+clientError+') · showing saved rates')}
 finally{await new Promise(r=>setTimeout(r,Math.max(0,1200-(Date.now()-started))));busy=false;$('dashboard').classList.remove('busy');smoke(false);$('pull').classList.remove('spin');draw();if(window.Trends)Trends.redraw()}
}
window.refresh=refresh;
// Opening from the app icon or the widget, or returning to the app: reload only when the last load is over 24 hours old. Pulling down always reloads.
function refreshIfStale(){if(!rates||!(Date.now()-rates.receivedAt<STALE_MS))refresh(false);if(window.Trends)Trends.loadIfStale()}
window.refreshIfStale=refreshIfStale;
// Tap feedback: highlight the section's figure (Android holo blue, as the WebView default) and tick, then open its trend.
let tapTimer;
function tapped(item){const f=$(item);clearTimeout(tapTimer);document.querySelectorAll('.price.pressed').forEach(e=>e.classList.remove('pressed'));f.classList.add('pressed');try{AndroidRates.tick()}catch(e){}tapTimer=setTimeout(()=>{Trends.open(item);f.classList.remove('pressed')},260)}
// Which rate section was tapped (rows and forex columns of the 432×514 face).
function itemAt(event){const own=event.target.closest&&event.target.closest('[data-item]');if(own)return own.dataset.item;const r=$('dashboard').getBoundingClientRect(),x=(event.clientX-r.left)/r.width,y=(event.clientY-r.top)/r.height;if(x<.04||x>.96)return null;if(y>=.295&&y<.43)return'gold';if(y>=.43&&y<.565)return'silver';if(y>=.565&&y<.70)return'platinum';if(y>=.72&&y<.96)return x<.35?'usd':x<.63?'eur':'gbp';return null}
// Pull down anywhere to refresh.
const PULL=80;let pullStart=null,pullY=0;
function pullView(y){const el=$('pull');el.style.transform=y>0?'translateY('+(Math.min(y,PULL+30)/1.5-48+16)+'px)':'';el.style.opacity=y>0?Math.min(1,y/PULL):'';el.firstChild.style.transform=y>0?'rotate('+y*3+'deg)':'';el.classList.toggle('ready',y>=PULL)}
document.addEventListener('touchstart',e=>{pullStart=busy||e.touches.length>1||(window.Trends&&Trends.busy())||(e.target.closest&&(e.target.closest('.menu')||(e.target.closest('#chart')&&window.Trends&&Trends.zoomed())))?null:e.touches[0].clientY;pullY=0},{passive:true});
document.addEventListener('touchmove',e=>{if(pullStart===null)return;if(e.touches.length>1){pullStart=null;pullY=0;pullView(0);return}pullY=Math.max(0,e.touches[0].clientY-pullStart);if(pullY>0){e.preventDefault();pullView(pullY)}},{passive:false});
document.addEventListener('touchend',()=>{if(pullStart===null)return;const go=pullY>=PULL;pullStart=null;pullY=0;pullView(0);if(go)(window.Trends&&Trends.isOpen()?Trends.reload():refresh(true))});
try{const saved=JSON.parse(AndroidRates.savedRates());if(validResponse(saved))rates=saved}catch(error){}
$('date').addEventListener('click',event=>{event.stopPropagation();showUpdates()});$('dashboard').addEventListener('click',event=>{const item=itemAt(event);if(item&&window.Trends)tapped(item)});new ResizeObserver(fit).observe($('dashboard'));draw();setInterval(clock,1000);
refreshIfStale();
const art=new Image();art.onload=()=>{const canvas=$('art');canvas.width=art.width;canvas.height=Math.round(art.width*514/432);const ctx=canvas.getContext('2d');ctx.scale(canvas.width/432,canvas.height/514);ctx.drawImage(art,0,0,432,514);for(const [y,h] of [[155,51],[224,51],[290,51]])ctx.drawImage(art,225/432*art.width,y/514*art.height,5/432*art.width,h/514*art.height,232,y,7,h) };art.src='background.png';
