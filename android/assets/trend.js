'use strict';
// Trend view: opened by tapping a rate on the dashboard.
// Each view (item × range) comes ready-made from the API (?item=&range=, at most 15 points with high and low), is saved
// on the phone and downloaded again only when its copy is over 24 hours old (pull down forces it). Today's dashboard rate
// is merged into the newest point, so the chart always ends where the dashboard is.
// Daily = last 15 days; Weekly / Monthly / Yearly = closing rate of each of the last 6 weeks / months / years.
const Trends=(()=>{
 const ITEMS={gold:{name:'Gold 24K',unit:'Per 10 G',icon:'coin-gold.png',rupee:true},silver:{name:'Silver 999',unit:'Per 100 G',icon:'coin-silver.png',rupee:true},platinum:{name:'Platinum',unit:'Per 10 G',icon:'coin-platinum.png',rupee:true},usd:{name:'US Dollar',unit:'1 USD in INR',symbol:'$'},eur:{name:'Euro',unit:'1 EUR in INR',symbol:'€'},gbp:{name:'Pound Sterling',unit:'1 GBP in INR',symbol:'£'}};
 const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const VIEW_STALE_MS=24*60*60*1000;
 const el=id=>document.getElementById(id);
 let item='gold',range='daily',loading=false,error=null,open=false;
 const views=new Map(),viewKey=()=>item+'|'+range;
 const fmt=v=>ITEMS[item].rupee?indian(v):v.toFixed(2);
 const money=v=>'₹ '+fmt(v);
 const short=v=>ITEMS[item].rupee?(v>=100000?(v/100000).toFixed(v>=1000000?1:2).replace(/\.?0+$/,'')+'L':v>=1000?(v/1000).toFixed(1).replace(/\.0$/,'')+'K':String(Math.round(v))):v.toFixed(2);
 const ymd=ms=>new Date(ms).toISOString().slice(0,10);
 const istToday=()=>ymd(Date.now()+19800000);
 const addDays=(d,n)=>ymd(Date.parse(d+'T00:00:00Z')+n*86400000);
 const dayLabel=d=>{const [,m,day]=d.split('-');return day+' '+MON[Number(m)-1]};
 const monthLabel=k=>{const [y,m]=k.split('-');return MON[Number(m)-1]+(y===istToday().slice(0,4)?'':' '+y.slice(2))};
 function weekStart(d){const day=new Date(d+'T00:00:00Z').getUTCDay();return addDays(d,-((day+6)%7))}
 function iconHtml(key){const it=ITEMS[key];return it.icon?'<img src="'+it.icon+'" alt="">':'<span class="sym">'+it.symbol+'</span>'}
 // Saved view for a key: {savedAt, view:{points:[{key,date,value}], high, low}}, read from the phone once.
 function stored(key){if(!views.has(key)){let v=null;try{v=JSON.parse(AndroidRates.savedTrendView(key)||'null')}catch(e){}views.set(key,v&&v.view&&Array.isArray(v.view.points)?v:null)}return views.get(key)}
 const BUCKET={daily:d=>d,weekly:weekStart,monthly:d=>d.slice(0,7),yearly:d=>d.slice(0,4)},LABEL={daily:dayLabel,weekly:dayLabel,monthly:monthLabel,yearly:y=>y};
 // The selected view with today's dashboard rate merged into its newest bucket (replacing it, or starting a new one).
 function series(){
  const saved=stored(viewKey());if(!saved)return{pts:[],hi:null,lo:null,has:false};
  const pts=saved.view.points.map(p=>({k:p.key,d:p.date,v:Number(p.value)}));let hi=saved.view.high,lo=saved.view.low;
  const live=validResponse(rates)&&rates.rates[item];
  if(live&&live.value>0&&/^\d{4}-\d{2}-\d{2}$/.test(live.date||'')&&(!pts.length||live.date>=pts[pts.length-1].d)){
   const k=BUCKET[range](live.date),last=pts[pts.length-1];
   if(last&&last.k===k){last.v=live.value;last.d=live.date}else pts.push({k,d:live.date,v:live.value});
   if(range==='daily'){const from=addDays(istToday(),-14);while(pts.length&&pts[0].d<from)pts.shift()}else while(pts.length>6)pts.shift();
   hi=hi===null?live.value:Math.max(hi,live.value);lo=lo===null?live.value:Math.min(lo,live.value);
  }
  return{pts:pts.map(p=>({k:p.k,label:LABEL[range](p.k),v:p.v})),hi,lo,has:true};
 }
 function renderPicker(){el('pick-icon').innerHTML=iconHtml(item);el('pick-name').textContent=ITEMS[item].name+' ('+ITEMS[item].unit+')';el('menu').innerHTML=Object.keys(ITEMS).map(k=>'<button role="option" data-key="'+k+'" aria-selected="'+(k===item)+'">'+iconHtml(k)+'<span>'+ITEMS[k].name+'<small>'+ITEMS[k].unit+'</small></span></button>').join('');document.querySelectorAll('#ranges button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.range===range)))}
 // Zoom (pinch, up to 6x) and pan (one finger while zoomed) work on the plot only; axes are redrawn for the visible range.
 // zoom.ox / zoom.oy are the top-left of the visible window inside the unzoomed plot, in plot pixels.
 let zoom={s:1,ox:0,oy:0},sel=null,geo=null;
 function resetView(){zoom={s:1,ox:0,oy:0};sel=null}
 function renderChart(){
  const box=el('plot'),chartBox=el('chart'),{pts,hi,lo,has}=series(),W=chartBox.clientWidth||320,H=chartBox.clientHeight||240;
  const when=longStamp(rates&&rates.receivedAt);el('note').textContent=when?'Last updated '+when:'';
  el('stats').hidden=pts.length<2;geo=null;
  if(loading&&!has){box.innerHTML='<p class="msg">Loading trend…</p>';return}
  if(error&&!has){box.innerHTML='<p class="msg error">Trend unavailable ('+error+')</p>';return}
  if(pts.length<2){box.innerHTML='<p class="msg">Not enough history yet for this range</p>';return}
  const vals=pts.map(p=>p.v);
  const vmin=Math.min(...vals),vmax=Math.max(...vals),pad=(vmax-vmin)*.12||vmax*.01;
  let y0=vmin-pad,y1=vmax+pad;const step=nice((y1-y0)/4);y0=Math.floor(y0/step)*step;y1=Math.ceil(y1/step)*step;
  const L=54,R=18,T=44,B=28,cw=W-L-R,ch=H-T-B,n=pts.length,zs=zoom.s;
  if(sel!==null&&sel>=n)sel=null;
  const X0=i=>L+(n===1?cw/2:i/(n-1)*cw),Y0=v=>T+(1-(v-y0)/(y1-y0))*ch;
  const X=i=>L+(X0(i)-L-zoom.ox)*zs,Y=v=>T+(Y0(v)-T-zoom.oy)*zs;
  const vAt=py=>y0+(1-(py-T)/ch)*(y1-y0),vTop=vAt(T+zoom.oy),vBot=vAt(T+zoom.oy+ch/zs);
  const xs=pts.map((p,i)=>X(i)),ys=pts.map(p=>Y(p.v)),inView=i=>xs[i]>=L-1&&xs[i]<=W-R+1&&ys[i]>=T-1&&ys[i]<=T+ch+1;
  geo={L,T,cw,ch,xs,ys,n,inView};
  const line=pts.map((p,i)=>(i?'L':'M')+xs[i].toFixed(1)+' '+ys[i].toFixed(1)).join(' ');
  const area=line+' L'+xs[n-1].toFixed(1)+' '+(T+ch)+' L'+xs[0].toFixed(1)+' '+(T+ch)+' Z';
  const gstep=nice((vTop-vBot)/4);let grid='';
  for(let v=Math.ceil(vBot/gstep-1e-9)*gstep;v<=vTop+gstep*1e-6;v+=gstep){const y=Y(v).toFixed(1);grid+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y+'" y2="'+y+'" class="grid"/><text x="'+(L-8)+'" y="'+y+'" class="ylab">'+short(v)+'</text>'}
  // X labels: visible points only, as many as fit without overlapping; the right-most visible point keeps its label.
  const visible=pts.map((p,i)=>i).filter(i=>xs[i]>=L-1&&xs[i]<=W-R+1),gap=60;let xl='',lastX=1e9;
  for(let k=visible.length-1;k>=0;k--){const i=visible[k],x=xs[i];if(lastX-x<gap)continue;lastX=x;const anchor=x-L<24?'start':W-R-x<24?'end':'middle';xl+='<text x="'+x.toFixed(1)+'" y="'+(H-8)+'" class="xlab" text-anchor="'+anchor+'">'+pts[i].label+'</text>'}
  // Bubble: the tapped point (value and its date/period) or, by default, the latest value.
  const t=sel===null?n-1:sel;let bubble='';
  if(inView(t)){const v=pts[t].v,label=sel===null?money(v):money(v)+' · '+(range==='weekly'?'wk ':'')+pts[t].label,bw=label.length*7+22,lx=xs[t],ly=ys[t],bx=Math.max(4,Math.min(W-4-bw,lx-bw/2)),by=ly-40<T-34?ly+14:ly-40;
   bubble='<line x1="'+lx+'" x2="'+lx+'" y1="'+(by<ly?by+26:by)+'" y2="'+ly+'" class="lead"/><circle cx="'+lx+'" cy="'+ly+'" r="'+(sel===null?5:6)+'" class="last'+(sel===null?'':' sel')+'"/><g class="bubble"><rect x="'+bx+'" y="'+by+'" width="'+bw+'" height="26" rx="13"/><text x="'+(bx+bw/2)+'" y="'+(by+13)+'">'+label+'</text></g>'}
  const dots=pts.map((p,i)=>'<circle cx="'+xs[i].toFixed(1)+'" cy="'+ys[i].toFixed(1)+'" r="2.6" class="dot"/>').join('');
  box.innerHTML='<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+ITEMS[item].name+' trend"><defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5c542" stop-opacity=".45"/><stop offset="1" stop-color="#f5c542" stop-opacity="0"/></linearGradient><linearGradient id="stroke" x1="0" x2="1"><stop offset="0" stop-color="#b8860b"/><stop offset="1" stop-color="#ffe680"/></linearGradient><clipPath id="plotclip"><rect x="'+(L-7)+'" y="'+(T-7)+'" width="'+(cw+14)+'" height="'+(ch+7)+'"/></clipPath></defs>'+grid+'<g clip-path="url(#plotclip)"><path d="'+area+'" fill="url(#fill)"/><path d="'+line+'" class="line"/>'+dots+'</g>'+bubble+xl+'</svg>'
   +(zs>1?'<button class="zreset" id="zreset" aria-label="Reset zoom">&#10226; Reset</button>':'<span class="zhint">Pinch to zoom</span>');
  const last=pts[n-1],change=(last.v-pts[0].v)/pts[0].v*100,up=change>=0;
  el('chg').className='stat change '+(up?'up':'down');el('chg-v').textContent=(up?'▲ +':'▼ ')+change.toFixed(2)+'%';el('chg-l').textContent='since '+pts[0].label;
  el('hi-v').textContent=money(hi);el('lo-v').textContent=money(lo);
 }
 // Gestures on the chart: pinch to zoom, drag to pan while zoomed, tap a point to show its value (tap again or on empty space to clear).
 let gesture=null,frame=0;
 function redraw(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;renderChart()})}
 function clampZoom(z){const g=geo;if(!g)return z;z.s=Math.max(1,Math.min(6,z.s));if(z.s<1.01)return{s:1,ox:0,oy:0};z.ox=Math.max(0,Math.min(g.cw-g.cw/z.s,z.ox));z.oy=Math.max(0,Math.min(g.ch-g.ch/z.s,z.oy));return z}
 function local(t){const r=el('chart').getBoundingClientRect();return{x:t.clientX-r.left,y:t.clientY-r.top}}
 function startGesture(e){
  const ts=e.touches;if(!geo){gesture=null;return}
  if(ts.length>=2){const a=local(ts[0]),b=local(ts[1]),m={x:(a.x+b.x)/2,y:(a.y+b.y)/2};gesture={kind:'pinch',d:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),z:{...zoom},ax:zoom.ox+(m.x-geo.L)/zoom.s,ay:zoom.oy+(m.y-geo.T)/zoom.s}}
  else if(ts.length===1){const p=local(ts[0]);gesture={kind:'one',x:p.x,y:p.y,z:{...zoom},moved:false}}
 }
 const chart=el('chart'),layer=el('ctouch');
 layer.addEventListener('touchstart',e=>{startGesture(e);if(e.touches.length>=2||zoom.s>1)e.preventDefault()},{passive:false});
 layer.addEventListener('touchmove',e=>{
  if(!gesture||!geo)return;const ts=e.touches;
  if(gesture.kind==='pinch'&&ts.length>=2){e.preventDefault();const a=local(ts[0]),b=local(ts[1]),m={x:(a.x+b.x)/2,y:(a.y+b.y)/2},s=Math.max(1,Math.min(6,gesture.z.s*Math.hypot(b.x-a.x,b.y-a.y)/gesture.d));zoom=clampZoom({s,ox:gesture.ax-(m.x-geo.L)/s,oy:gesture.ay-(m.y-geo.T)/s});redraw();return}
  if(gesture.kind==='one'&&ts.length===1){const p=local(ts[0]),dx=p.x-gesture.x,dy=p.y-gesture.y;if(Math.hypot(dx,dy)>8)gesture.moved=true;if(zoom.s>1&&gesture.moved){e.preventDefault();zoom=clampZoom({s:gesture.z.s,ox:gesture.z.ox-dx/gesture.z.s,oy:gesture.z.oy-dy/gesture.z.s});redraw()}return}
  if(ts.length>=2)startGesture(e);
 },{passive:false});
 layer.addEventListener('touchend',e=>{
  const g=gesture;if(e.touches.length){startGesture(e);if(gesture)gesture.moved=true;return}gesture=null;
  if(!g||g.kind!=='one'||g.moved||!geo)return;
  let best=null,dist=30;for(let i=0;i<geo.n;i++){if(!geo.inView(i))continue;const d=Math.hypot(geo.xs[i]-g.x,geo.ys[i]-g.y);if(d<=dist){best=i;dist=d}}
  sel=best===null||best===sel?null:best;if(best!==null){try{AndroidRates.tick()}catch(err){}}renderChart();
 },{passive:true});
 layer.addEventListener('touchcancel',()=>{gesture=null},{passive:true});
 chart.addEventListener('click',e=>{if(e.target.closest('#zreset')){zoom={s:1,ox:0,oy:0};renderChart()}});
 function nice(x){const p=Math.pow(10,Math.floor(Math.log10(x))),f=x/p;return(f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*p}
 // Download the selected view unless its saved copy is under 24 hours old (force: pull down). Smoke while downloading.
 async function load(force){
  const key=viewKey(),saved=stored(key);
  if(loading||(!force&&saved&&Date.now()-saved.savedAt<VIEW_STALE_MS))return;
  loading=true;error=null;smoke(true);renderChart();
  const [it,rg]=key.split('|');
  try{const body=await bridge(id=>AndroidRates.trendView(id,it,rg));if(!body||!Array.isArray(body.points))throw new Error('E902');const entry={savedAt:Date.now(),view:{points:body.points,high:body.high,low:body.low}};views.set(key,entry);try{AndroidRates.saveTrendView(key,JSON.stringify(entry))}catch(e){}}
  catch(e){error=/^E\d{3}$/.test(e.message)?e.message:'E902';if(saved)toast('Trend unavailable ('+error+') · showing saved trend')}
  finally{loading=false;if(!busy)smoke(false);renderChart();if(open&&viewKey()!==key)load(false)}
 }
 function show(key){item=key;error=null;resetView();renderPicker();closeMenu();el('trends').hidden=false;document.body.classList.add('trend-open');open=true;innerView(true);requestAnimationFrame(renderChart);load(false)}
 function hide(){el('trends').hidden=true;document.body.classList.remove('trend-open');open=false;innerView(false);closeMenu()}
 function innerView(v){try{AndroidRates.innerView(v)}catch(e){}}
 function closeMenu(){el('menu').hidden=true;el('picker').setAttribute('aria-expanded','false')}
 el('back').addEventListener('click',()=>history.back());
 window.addEventListener('popstate',()=>{if(open)hide()});
 el('ranges').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;range=b.dataset.range;error=null;resetView();renderPicker();renderChart();load(false)});
 el('picker').addEventListener('click',()=>{const m=el('menu');m.hidden=!m.hidden;el('picker').setAttribute('aria-expanded',String(!m.hidden))});
 el('menu').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;item=b.dataset.key;error=null;resetView();renderPicker();closeMenu();renderChart();load(false)});
 new ResizeObserver(()=>{if(open)renderChart()}).observe(chart);
 return{open(key){if(!ITEMS[key])return;if(!open)history.pushState({trend:1},'');show(key)},isOpen:()=>open,busy:()=>loading,zoomed:()=>zoom.s>1,reload:()=>{resetView();renderChart();load(true)},loadIfStale:()=>{if(open)load(false)},redraw:()=>{if(open)renderChart()}};
})();
window.Trends=Trends;
