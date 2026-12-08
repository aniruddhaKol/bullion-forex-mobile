const FX_KEYS=['usd','eur','gbp'],METAL_KEYS=['gold','silver','platinum'];
function validResponse(r){return!!r&&r.v===1&&!!r.rates&&typeof r.rates==='object'}
function rateValue(r,key){const rate=validResponse(r)&&r.rates[key];const v=rate&&rate.value;return typeof v==='number'&&Number.isFinite(v)&&v>0?v:null}
function international(r,key){return validResponse(r)&&!!r.rates[key]&&r.rates[key].source==='INTL'}
function errorCode(r,key){const group=FX_KEYS.includes(key)?'forex':key;const e=validResponse(r)&&Array.isArray(r.errors)&&r.errors.find(e=>e&&(e.rate===group||e.rate==='all'));return e?e.code:null}
function errorCodes(r){return validResponse(r)&&Array.isArray(r.errors)?[...new Set(r.errors.map(e=>e&&e.code).filter(Boolean))]:[]}
const MONTHS_LONG=['January','February','March','April','May','June','July','August','September','October','November','December'];
function longStamp(ms){if(!Number.isFinite(ms))return null;const d=new Date(ms),n=d.getDate(),suf=n%10===1&&n!==11?'st':n%10===2&&n!==12?'nd':n%10===3&&n!==13?'rd':'th',p=x=>String(x).padStart(2,'0');return n+suf+' '+MONTHS_LONG[d.getMonth()]+' '+d.getFullYear()+' '+p(d.getHours())+':'+p(d.getMinutes())}
function indian(value){const s=String(Math.round(value));return s.length<=3?s:s.slice(0,-3).replace(/\B(?=(\d{2})+(?!\d))/g,',')+','+s.slice(-3)}
