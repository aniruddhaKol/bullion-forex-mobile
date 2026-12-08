'use strict';
// Trend view: opened by tapping a rate on the dashboard.
// Daily rows come from the API (?days=2200), are saved on the phone and refetched only when older than 24 hours (history rows rarely change; today comes from the dashboard rate).
// Daily = last 15 days; Weekly / Monthly / Yearly = closing rate of each of the last 6 weeks / months / years.
const Trends=(()=>{
 const ITEMS={gold:{name:'Gold 24K',unit:'Per 10 G',icon:'coin-gold.png',rupee:true},silver:{name:'Silver 999',unit:'Per 100 G',icon:'coin-silver.png',rupee:true},platinum:{name:'Platinum',unit:'Per 10 G',icon:'coin-platinum.png',rupee:true},usd:{name:'US Dollar',unit:'1 USD in INR',symbol:'$'},eur:{name:'Euro',unit:'1 EUR in INR',symbol:'€'},gbp:{name:'Pound Sterling',unit:'1 GBP in INR',symbol:'£'}};
 const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const TREND_DAYS=2200,TREND_STALE_MS=24*60*60*1000;
 const el=id=>document.getElementById(id);
 let item='gold',range='daily',rows=null,loadedAt=0,loading=false,error=null,open=false;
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
 // All daily values for the item, with today's dashboard rate merged in so the chart ends where the dashboard is.
 function daily(){
  const map=new Map();(rows||[]).forEach(r=>{if(typeof r[item]==='number'&&r[item]>0)map.set(r.day,r[item])});
  const live=validResponse(rates)&&rates.rates[item];if(live&&live.value>0&&/^\d{4}-\d{2}-\d{2}$/.test(live.date||''))map.set(live.date,live.value);
  return[...map].sort((a,b)=>a[0]<b[0]?-1:1).map(([d,v])=>({d,v}));
 }
 // Buckets for the selected range: {key, label, v (closing value)}, plus the span start for high/low.
 function series(){
  const all=daily(),today=istToday();let from,key,label;
  if(range==='daily'){from=addDays(today,-14);key=d=>d;label=dayLabel}
  else if(range==='weekly'){from=addDays(weekStart(today),-35);key=weekStart;label=dayLabel}
  else if(range==='monthly'){const t=new Date(today+'T00:00:00Z');from=ymd(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()-5,1));key=d=>d.slice(0,7);label=monthLabel}
  else{from=(Number(today.slice(0,4))-5)+'-01-01';key=d=>d.slice(0,4);label=y=>y}
  const span=all.filter(p=>p.d>=from),buckets=new Map();span.forEach(p=>buckets.set(key(p.d),p.v));
  return{span,pts:[...buckets].map(([k,v])=>({k,label:label(k),v}))};
 }
 function renderPicker(){el('pick-icon').innerHTML=iconHtml(item);el('pick-name').textContent=ITEMS[item].name+' ('+ITEMS[item].unit+')';el('menu').innerHTML=Object.keys(ITEMS).map(k=>'<button role="option" data-key="'+k+'" aria-selected="'+(k===item)+'">'+iconHtml(k)+'<span>'+ITEMS[k].name+'<small>'+ITEMS[k].unit+'</small></span></button>').join('');document.querySelectorAll('#ranges button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.range===range)))}
 function renderChart(){
  const box=el('chart'),{span,pts}=series(),W=box.clientWidth||320,H=box.clientHeight||240;
  const when=longStamp(rates&&rates.receivedAt);el('note').textContent=when?'Last updated '+when:'';
  el('stats').hidden=pts.length<2;
  if(loading&&!rows){box.innerHTML='<p class="msg">Loading trend…</p>';return}
  if(error&&!rows){box.innerHTML='<p class="msg error">Trend unavailable ('+error+')</p>';return}
  if(pts.length<2){box.innerHTML='<p class="msg">Not enough history yet for this range</p>';return}
  const vals=pts.map(p=>p.v),spanVals=span.map(p=>p.v),hi=Math.max(...spanVals),lo=Math.min(...spanVals);
  const vmin=Math.min(...vals),vmax=Math.max(...vals),pad=(vmax-vmin)*.12||vmax*.01;
  let y0=vmin-pad,y1=vmax+pad;const step=nice((y1-y0)/4);y0=Math.floor(y0/step)*step;y1=Math.ceil(y1/step)*step;
  const L=54,R=18,T=44,B=28,cw=W-L-R,ch=H-T-B,n=pts.length;
  const X=i=>L+(n===1?cw/2:i/(n-1)*cw),Y=v=>T+(1-(v-y0)/(y1-y0))*ch;
  const line=pts.map((p,i)=>(i?'L':'M')+X(i).toFixed(1)+' '+Y(p.v).toFixed(1)).join(' ');
  const area=line+' L'+X(n-1).toFixed(1)+' '+(T+ch)+' L'+X(0).toFixed(1)+' '+(T+ch)+' Z';
  let grid='';for(let v=y0;v<=y1+step/2;v+=step){const y=Y(v).toFixed(1);grid+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y+'" y2="'+y+'" class="grid"/><text x="'+(L-8)+'" y="'+y+'" class="ylab">'+short(v)+'</text>'}
  // X labels: as many as fit without overlapping (about 52 px each); the last point is always labelled.
  const gap=60,every=Math.max(1,Math.ceil(n/Math.max(2,Math.floor(cw/gap)+1)));let xl='',lastX=1e9;
  for(let i=n-1;i>=0;i-=every){const x=X(i);if(lastX-x<gap)continue;lastX=x;xl+='<text x="'+x.toFixed(1)+'" y="'+(H-8)+'" class="xlab" text-anchor="'+(i===0?'start':i===n-1?'end':'middle')+'">'+pts[i].label+'</text>'}
  const last=pts[n-1],lx=X(n-1),ly=Y(last.v),label=money(last.v),bw=label.length*7.6+22,bx=Math.max(L,Math.min(W-R-bw,lx-bw/2)),by=Math.max(4,ly-40);
  const dots=pts.map((p,i)=>'<circle cx="'+X(i).toFixed(1)+'" cy="'+Y(p.v).toFixed(1)+'" r="2.6" class="dot"/>').join('');
  box.innerHTML='<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+ITEMS[item].name+' trend"><defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5c542" stop-opacity=".45"/><stop offset="1" stop-color="#f5c542" stop-opacity="0"/></linearGradient><linearGradient id="stroke" x1="0" x2="1"><stop offset="0" stop-color="#b8860b"/><stop offset="1" stop-color="#ffe680"/></linearGradient></defs>'+grid+'<path d="'+area+'" fill="url(#fill)"/><path d="'+line+'" class="line"/>'+dots+'<line x1="'+lx+'" x2="'+lx+'" y1="'+(by+26)+'" y2="'+ly+'" class="lead"/><circle cx="'+lx+'" cy="'+ly+'" r="5" class="last"/><g class="bubble"><rect x="'+bx+'" y="'+by+'" width="'+bw+'" height="26" rx="13"/><text x="'+(bx+bw/2)+'" y="'+(by+13)+'">'+label+'</text></g>'+xl+'</svg>';
  const change=(last.v-pts[0].v)/pts[0].v*100,up=change>=0;
  el('chg').className='stat change '+(up?'up':'down');el('chg-v').textContent=(up?'▲ +':'▼ ')+change.toFixed(2)+'%';el('chg-l').textContent='since '+pts[0].label;
  el('hi-v').textContent=money(hi);el('lo-v').textContent=money(lo);
 }
 function nice(x){const p=Math.pow(10,Math.floor(Math.log10(x))),f=x/p;return(f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*p}
 // Saved trend (on the phone) so opening Trends doesn't always download.
 try{const saved=JSON.parse(AndroidRates.savedTrend()||'null');if(saved&&Array.isArray(saved.trend)){rows=saved.trend;loadedAt=saved.loadedAt||0}}catch(e){}
 async function load(force){
  if(loading||(!force&&rows&&Date.now()-loadedAt<TREND_STALE_MS))return;
  loading=true;smoke(true);renderChart();
  try{const body=await bridge(id=>AndroidRates.trend(id,TREND_DAYS));if(!body||!Array.isArray(body.trend))throw new Error('E902');rows=body.trend;loadedAt=Date.now();error=null;try{AndroidRates.saveTrend(JSON.stringify({loadedAt,trend:rows}))}catch(e){}}
  catch(e){error=/^E\d{3}$/.test(e.message)?e.message:'E902';if(rows)toast('Trend unavailable ('+error+') · showing saved trend')}
  finally{loading=false;if(!busy)smoke(false);renderChart()}
 }
 function show(key){item=key;renderPicker();closeMenu();el('trends').hidden=false;document.body.classList.add('trend-open');open=true;innerView(true);requestAnimationFrame(renderChart);load(false)}
 function hide(){el('trends').hidden=true;document.body.classList.remove('trend-open');open=false;innerView(false);closeMenu()}
 function innerView(v){try{AndroidRates.innerView(v)}catch(e){}}
 function closeMenu(){el('menu').hidden=true;el('picker').setAttribute('aria-expanded','false')}
 el('back').addEventListener('click',()=>history.back());
 window.addEventListener('popstate',()=>{if(open)hide()});
 el('ranges').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;range=b.dataset.range;renderPicker();renderChart()});
 el('picker').addEventListener('click',()=>{const m=el('menu');m.hidden=!m.hidden;el('picker').setAttribute('aria-expanded',String(!m.hidden))});
 el('menu').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;item=b.dataset.key;renderPicker();closeMenu();renderChart()});
 new ResizeObserver(()=>{if(open)renderChart()}).observe(el('chart'));
 return{open(key){if(!ITEMS[key])return;if(!open)history.pushState({trend:1},'');show(key)},isOpen:()=>open,busy:()=>loading,reload:()=>load(true),loadIfStale:()=>{if(open)load(false)},redraw:()=>{if(open)renderChart()}};
})();
window.Trends=Trends;
