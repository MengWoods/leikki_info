import { convert } from 'html-to-text';

const clean = html => convert(html, { wordwrap:false, selectors:[{selector:'a',options:{ignoreHref:true}}] }).replace(/\s+/g,' ').trim();
const clock = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function helsinkiTime(value) {
  const utc = Date.parse(value.replace(' ','T')+'Z');
  for (const offset of [2,3]) {
    const date = new Date(utc-offset*3600000);
    if (Number.isFinite(+date) && clock.format(date) === value) return date.toISOString();
  }
  throw Error('Invalid Helsinki time');
}
async function request(url, options={}) {
  const response = await fetch(url,{...options,signal:AbortSignal.timeout(45000)});
  if (!response.ok) throw Error('HTTP '+response.status);
  return response;
}
function session(city, venue, address, url, title, description, start, end) {
  return { id:url+'#'+start, official:url, name:{fi:title}, description:{fi:description},
    start_time:start, end_time:end, event_status:'EventScheduled',
    location:{name:{fi:venue},street_address:{fi:address},divisions:[{type:'muni',ocd_id:'kunta:'+city}]} };
}
export function vantaaEvents(pages) {
  const rows=[];
  for (const p of pages) {
    const e=p.event, place=p.locations?.[0];
    if (!place || p.locations.length!==1 || !/\b(vantaa|vanda)\b/i.test(place.address) ||
        e?.isSuperEvent || p.privacy==='private' || !p.name || /peruttu|cancelled/i.test(p.name)) continue;
    for (const d of e?.dates || []) {
      if (!d.start || d.isCancelled || d.isSoldOut) continue;
      const row=session('vantaa',place.name || place.address.split(',')[0],place.address,
        'https://tapahtumat.vantaa.fi/fi-FI/page/'+p._id,p.name,
        [d.info,p.descriptionLong || p.descriptionShort].filter(Boolean).join(' '),d.start,d.end);
      row.short_description={fi:p.descriptionShort || clean(row.description.fi).slice(0,320)};
      row.family=p.globalContentCategories?.includes('Kids and family');
      row.event_registration_link=d.urlSignUp || e.urlSignUp;
      const ticket=d.urlPurchaseTicket || e.urlPurchaseTicket;
      if (ticket) row.offers=[{info_url:{fi:ticket}}];
      rows.push(row);
    }
  }
  return rows;
}
async function vantaa(base) {
  const url=base+'api/collection/5c9cc56fe33d397bc570285c/content/62fb9f9534526166879176f4?country=FI&hashtagsForContentSelection=&lang=fi&mode=event&sort=startDate';
  const {pages}=await (await request(url)).json();
  if (!pages?.length || !pages.some(p=>p.event?.dates?.length)) throw Error('Missing Vantaa dates');
  return vantaaEvents(pages);
}
async function emma(base,week) {
  const html=await (await request(base+'tapahtumat/')).text();
  const urls=new Set([...html.matchAll(/href="(https:\/\/emmamuseum\.fi\/tapahtuma\/[\w-]+\/)"/g)].map(m=>m[1]));
  if (!urls.size) throw Error('Missing EMMA links');
  const rows=[];
  for (const url of urls) {
    const page=await (await request(url)).text();
    const meta=JSON.parse(page.match(/var dataLayer_content = (\{.*?\});/)?.[1] || '{}').pagePostTerms?.meta;
    if (!meta?.start_date || !meta.end_date || meta.emma_club_exclusive==='1' || meta.location!=='EMMA') continue;
    if (!week.days.includes(meta.start_date.slice(0,10))) continue;
    const title=page.match(/property="og:title" content="([^"]+)"/)?.[1];
    if (title && !/peruttu/i.test(title)) rows.push(session('espoo','EMMA','',url,title,meta.description || meta.excerpt,
      helsinkiTime(meta.start_date),helsinkiTime(meta.end_date)));
  }
  return rows;
}
const pad=n=>String(n).padStart(2,'0');
function timed(city,venue,url,title,description,date,h,m,h2,m2) {
  const time=(hour,min)=>helsinkiTime(date+' '+pad(hour)+':'+pad(min || 0)+':00');
  return session(city,venue,'',url,title,description,time(h,m),time(h2,m2));
}
async function museum(base,week) {
  const html=await (await request(base+'ohjelmisto/')).text();
  if (!html.includes('Museo Leikki')) throw Error('Missing programme');
  const rows=[];
  for (const [,day,month,url,title,h,m,h2,m2] of html.matchAll(/(\d{1,2})\.(\d{1,2})\.\s*<a href="(https:\/\/museoleikki\.fi\/[\w-]+\/)"[^>]*>([^<]+)<\/a>\s*klo (\d{1,2})(?:[.:](\d\d))?\s*[–-]\s*(\d{1,2})(?:[.:](\d\d))?/gi)) {
    const date=week.days.find(d=>d.endsWith('-'+pad(month)+'-'+pad(day)));
    if (!date) continue;
    const detail=clean(await (await request(url)).text());
    if (!detail.includes(date.slice(0,4)) || /peruttu/i.test(title)) continue;
    rows.push({...timed('espoo','Museo Leikki',url,title,'',date,h,m,h2,m2),family:true});
  }
  return rows;
}
async function mll(base,week) {
  const rows=[];
  for (let page=1;page<=20;page++) {
    const body=new URLSearchParams({register:'',page,from:base+'tapahtumahaku/'});
    const data=await (await request(base+'wp-json/mll/v1/events',{method:'POST',body})).json();
    for (const html of data.events) {
      const match=clean(html).match(/(\d{1,2})\.(\d{1,2})\.(\d{4}) klo (\d+):(\d+)\s*[-–]\s*(\d+):(\d+)/);
      if (!match) continue;
      const [,d,mo,y,h,m,h2,m2]=match, date=y+'-'+pad(mo)+'-'+pad(d);
      if (!week.days.includes(date)) continue;
      const city=clean(html).match(/\b(espoo|helsinki|vantaa)\b/i)?.[1].toLowerCase();
      const url=html.match(/href="(https:\/\/www\.mll\.fi\/tapahtumat\/[^"]+)"/)?.[1];
      if (!city || !url || /verkossa|webinaari|peruttu/i.test(clean(html))) continue;
      const title=clean(html.match(/<h3[^>]*>(.*?)<\/h3>/s)?.[1] || '');
      if (title) rows.push(timed(city,'MLL',url,title,clean(html),date,h,m,h2,m2));
    }
    if (!data.pagination?.includes('next page-numbers')) return rows;
  }
  throw Error('MLL pagination limit');
}
export const extraFeeds=[
  ['vantaa','Vantaa','https://tapahtumat.vantaa.fi/',vantaa],
  ['heureka','Heureka','https://www.heureka.fi/',heureka],
  ['emma','EMMA','https://emmamuseum.fi/',emma],
  ['museum','Museo Leikki','https://museoleikki.fi/',museum],
  ['mll','MLL','https://www.mll.fi/',mll]
].map(([id,name,base,read])=>({id,name,base,read}));

// Read the published data arrays as JSON. Never evaluate page scripts.
export function heurekaEvents(html,week,base='https://www.heureka.fi/') {
  const section=name=>{
    const raw=html.split('window.'+name+' = [')[1]?.split('];')[0];
    if (raw===undefined) throw Error('Missing Heureka '+name);
    return raw;
  };
  const parse=name=>JSON.parse('['+section(name).replace(/^([ \t]*)(\w+):/gm,'$1"$2":')+']');
  const events=parse('eventCalendarData');
  const exceptions=parse('eventExceptionsData').sort((a,b)=>b.alkaa.localeCompare(a.alkaa));
  const closed=section('disabledHolidays');
  const weekdays=['sunnuntai','maanantai','tiistai','keskiviikko','torstai','perjantai','lauantai'];
  const rows=[];
  for (const date of week.days) {
    if (closed.includes(date)) continue;
    const day=weekdays[new Date(date).getUTCDay()];
    for (const event of events) {
      if (event.koko_paiva==='Kyllä' || !(event.kesto>0)) continue;
      const override=exceptions.find(x=>x.appliesToEvents.includes(event.nimi) &&
        (!x.alkaa || date>=x.alkaa) && (!x.paattyy || date<=x.paattyy));
      if (!override && ((event.alkamispaiva && date<event.alkamispaiva) || (event.paattymispaiva && date>event.paattymispaiva))) continue;
      const url=new URL(event.tapahtumasivu || event.tapahtumasivu_blog_post || 'pages/tapahtumakalenteri',base);
      if (url.origin!==new URL(base).origin) continue;
      for (const slot of (override || event).ajat[day] || []) {
        const match=slot?.match(/^(\d{1,2})[.:](\d\d)$/);
        if (!match) continue;
        const start=helsinkiTime(date+' '+pad(match[1])+':'+match[2]+':00');
        const end=new Date(Date.parse(start)+event.kesto*60000).toISOString();
        const row=session('vantaa','Heureka','',url.href,event.nimi,event.kategoria,start,end);
        row.family=true;
        row.id+=':'+event.nimi;
        rows.push(row);
      }
    }
  }
  return rows;
}
async function heureka(base,week) {
  const rows=heurekaEvents(await (await request(base+'pages/tapahtumakalenteri')).text(),week,base);
  for (const url of new Set(rows.map(row=>row.official))) {
    if (!url.startsWith(base+'blogs/')) continue;
    try {
      const html=await (await request(url)).text();
      const text=clean(html.match(/<main[\s\S]*?<\/main>/)?.[0] || '');
      const age=text.slice(0,1200).match(/Ikä(?:suositus|raja)\s*(?:Sopii (?:parhaiten )?)?(?:kaikenikäisille|(?:yli )?\d+(?:[–-]\d+)?(?:-vuotiaille|\+))/i)?.[0];
      for (const row of rows.filter(r=>r.official===url)) {
        if (age) row.description.fi+=' · '+age.replace(/(suositus|raja)/i,'$1 ');
        if (/kuulu(?:u|vat) Heureka-lipun hintaan/i.test(text)) row.admission=true;
        if (/Kieli\s*Suomi\b/.test(text)) row.in_language=[{'@id':'language/fi/'}];
      }
    } catch { console.warn('Heureka details unavailable',url); }
  }
  return rows;
}
