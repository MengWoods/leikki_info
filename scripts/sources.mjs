import { heurekaAddress, usualHours } from './occurrences.mjs';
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
      const photo=[p.imageDesktop,p.imageMobile,p.imageList].find(value=>/^[a-f0-9]{64}$/i.test(value));
      if (photo) withImage(row,'https://localhub-oy.s3.eu-central-1.amazonaws.com/images/'+photo);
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
    if (title && !/peruttu/i.test(title)) rows.push(withImage(session('espoo','EMMA','',url,title,meta.description || meta.excerpt,
      helsinkiTime(meta.start_date),helsinkiTime(meta.end_date)), pageImage(page)));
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
    const page=await (await request(url)).text();
    const detail=clean(page);
    if (!detail.includes(date.slice(0,4)) || /peruttu/i.test(title)) continue;
    rows.push(withImage({...timed('espoo','Museo Leikki',url,title,'',date,h,m,h2,m2),family:true},pageImage(page)));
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
      if (title) rows.push(withImage(timed(city,'MLL',url,title,clean(html),date,h,m,h2,m2),html.match(/<img[^>]+src="([^"]+)"/)?.[1]));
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
  ['mll','MLL','https://www.mll.fi/',mll],
  ['citymuseum','Helsingin kaupunginmuseo','https://www.helsinginkaupunginmuseo.fi/',cityMuseum],
  ['lux','Lux Helsinki','https://luxhelsinki.fi/',lux],
  ['holidays','City of Espoo – holiday notices','https://www.espoo.fi/',holidayNotices]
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
        const row=session('vantaa','Heureka',heurekaAddress,url.href,event.nimi,event.kategoria,start,end);
        row.family=true;
        withImage(row,event.kuva);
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
        if (!row.images) withImage(row,pageImage(html));
        if (age) row.description.fi+=' · '+age.replace(/(suositus|raja)/i,'$1 ');
        if (/kuulu(?:u|vat) Heureka-lipun hintaan/i.test(text)) row.admission=true;
        if (/Kieli\s*Suomi\b/.test(text)) row.in_language=[{'@id':'language/fi/'}];
      }
    } catch { console.warn('Heureka details unavailable',url); }
  }
  return rows;
}

// Only take imagery supplied with this listing or its own detail page.
function pageImage(html) {
  return html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1];
}
function withImage(row,src) {
  if (!src || /default-og-image|placeholder|\/logo[.-]/i.test(src)) return row;
  const url=URL.parse(src.replaceAll('&amp;','&'),row.official);
  if (url?.protocol==='https:') row.images=[{url:url.href}];
  return row;
}
const mainText=html=>convert(html.match(/<main\b[\s\S]*?<\/main>/i)?.[0] || html,
  {wordwrap:false,selectors:[{selector:'a',options:{ignoreHref:true}},{selector:'img',format:'skip'}]}).replace(/\s+/g,' ').trim();
const iso=(y,m,d)=>y+'-'+pad(m)+'-'+pad(d);

export function luxEvents(html,week,url) {
  const text=mainText(html);
  const dates=text.match(/Lux Helsinki\s+(\d+)\.(\d+)\.(\d{4})\s*[–-]\s*(\d+)\.(\d+)\.(\d{4})/i);
  if (!dates) return [];
  const [,d,m,y,d2,m2,y2]=dates;
  const days=week.days.filter(day=>day>=iso(y,m,d) && day<=iso(y2,m2,d2));
  if (!days.length || /festivaali on peruttu/i.test(text)) return [];
  const hours=text.match(/teokset ovat avoinna klo\s*(\d+)(?:[.:](\d\d))?\s*[–-]\s*(\d+)(?:[.:](\d\d))?/i);
  if (!hours) throw Error('Missing Lux hours');
  const src=html.match(/<img[^>]+src="([^"]+)"[^>]+alt="Lux Helsinki alkaa/i)?.[1] || pageImage(html);
  const description=text.match(/Teokset sijoittuvat [^.]+\./i)?.[0] || 'Lux Helsinki';
  return days.map(date=>withImage({...timed('helsinki','Helsinki',url,'Lux Helsinki',description,date,...hours.slice(1)),family:true,name:{fi:'Lux Helsinki',en:'Lux Helsinki'}},src));
}
async function lux(base,week) {
  return luxEvents(await (await request(base)).text(),week,base);
}

export function museumHours(section,date) {
  const [regular,exceptions='']=mainText(section).split(/poikkeusaukioloajat/i);
  const [,m,d]=date.split('-').map(Number);
  const special=exceptions.match(new RegExp('\\b0?'+d+'\\.0?'+m+'\\.\\s*[^,]*?,\\s*(suljettu|\\d+(?:[.:]\\d\\d)?\\s*[–-]\\s*\\d+(?:[.:]\\d\\d)?)','i'));
  if (special) return special[1].toLowerCase()==='suljettu' ? '' : special[1];
  return usualHours({date,description:{fi:regular}});
}
async function cityMuseum(base,week) {
  const html=await (await request(base+'tapahtumat/')).text();
  const hours=await (await request(base+'aukioloajat/')).text();
  const rows=[], seen=new Set();
  for (const [,url,card] of html.matchAll(/<a class="events-results__card" href="([^"]+)">([\s\S]*?)<\/a>/g)) {
    if (!url.startsWith(base) || seen.has(url)) continue;
    seen.add(url);
    const title=clean(card.match(/<h3[^>]*>(.*?)<\/h3>/s)?.[1] || '');
    const venue=card.match(/<\/span><span class="ch-content__post-meta">([^<]+)<\/span>/)?.[1];
    if (!title || !venue || /peruttu/i.test(title)) continue;
    const slots=[];
    const match=card.match(/(\d+)\.(\d+)\.(\d{4}) klo (\d+)[.:](\d\d)[–-](\d+)[.:](\d\d)/);
    if (match) {
      const date=iso(match[3],match[2],match[1]);
      if (week.days.includes(date)) slots.push([date,...match.slice(4)]);
    } else if (card.includes('Pysyväisnäyttely') && /^(Lasten kaupunki|Ratikkamatka)$/i.test(title)) {
      const section=[...hours.matchAll(/<article id="[^"]+" class="opening-hours__location">([\s\S]*?)<\/article>/g)]
        .find(([,part])=>part.includes('>'+venue+'<'))?.[1];
      if (!section) throw Error('Missing museum schedule');
      for (const date of week.days) {
        const range=museumHours(section,date).match(/^(\d+)(?:[.:](\d\d))?\s*[–-]\s*(\d+)(?:[.:](\d\d))?$/);
        if (range) slots.push([date,...range.slice(1)]);
      }
    }
    if (!slots.length) continue;
    const page=await (await request(url)).text();
    const text=mainText(page).split('Saapumisohjeet').at(-1).slice(0,1200);
    if (/tapahtuma on peruttu/i.test(text)) continue;
    const summary=page.match(/property="og:description" content="([^"]+)"/)?.[1] || text.slice(0,260);
    for (const slot of slots) {
      const row=timed('helsinki',venue,url,title,summary,...slot);
      const address=page.match(/<p[^>]*>\s*([^<>]+, 00\d{3} Helsinki)\s*<\/p>/)?.[1];
      if (address) row.location.street_address.fi=address.trim();
      row.family=/lapsi|lapsille|perhe|kaikenikäis|joulusatuja|ratikkamatka|lasten kaupunki/i.test(title+' '+text);
      if (/vapaa pääsy/i.test(text)) row.offers=[{is_free:true}];
      rows.push(withImage(row,pageImage(page) || card.match(/<img[^>]+src="([^"]+)"/)?.[1]));
    }
  }
  if (!seen.size) throw Error('Missing city museum listings');
  return rows;
}

export function holidayEvents(html,week,url) {
  const rows=[];
  const published=url.match(/uutiset\/(\d{4})\/(\d\d)\//);
  if (!published) return rows;
  for (const [,heading,list] of html.matchAll(/<strong>([^<]+)<\/strong><\/p>\s*<ul>([\s\S]*?)<\/ul>/gi)) {
    const venue=clean(heading).split(' (')[0];
    const ages=heading.match(/ikärajat\s+(\d+)\s*[-–]\s*(\d+)/i);
    for (const [,item] of list.matchAll(/<li>(.*?)<\/li>/gs)) {
      const line=clean(item);
      const dateParts=line.match(/^(\d+)\.(\d+)\.(\d{4})?/);
      if (!dateParts || /peruttu|suljettu/i.test(line)) continue;
      const [,d,m,y]=dateParts;
      const date=iso(y || +published[1]+Number(+published[2]>=10 && +m<=2),m,d);
      if (!week.days.includes(date)) continue;
      // The library can open earlier than the games. Keep grade-specific shifts separate.
      const games=line.match(/Pelit auki klo\s*(.+)/i);
      const shifts=games ? [games[1]] : line.split(/\s+ja\s+klo\s+/i);
      for (const shift of shifts) {
        const slot=shift.match(/^(?:\d+\.\d+\.(?:\d{4})?\s*klo\s*)?(\d+)(?:[.:](\d\d))?\s*[-–]\s*(\d+)(?:[.:](\d\d))?(.*)$/);
        if (!slot || +slot[3]<=+slot[1] || +slot[3]>=24) continue;
        const group=slot[5].replace(/^,\s*/,'').trim();
        if (!games && !/\d\.\s*lk/i.test(group)) continue;
        const title=games ? venue+' – pelit' : 'Nuorisotila '+venue+' · '+group;
        const row=timed('espoo',venue,url,title,games ? heading+' · '+line : title,date,...slot.slice(1,5));
        row.id+=':'+venue;
        row.name.en=games ? venue+' – games' : 'Youth centre '+venue+' · '+group;
        row.family=true;
        if (ages) [row.audience_min_age,row.audience_max_age]=ages.slice(1).map(Number);
        rows.push(withImage(row,pageImage(html)));
      }
    }
  }
  return rows;
}
async function holidayNotices(base,week) {
  const index=await (await request(base+'sitemap.xml')).text();
  const maps=[...index.matchAll(/<loc>https:\/\/www\.espoo\.fi\/sitemap\.xml\?page=(\d+)<\/loc>/g)];
  if (!maps.length) throw Error('Missing Espoo sitemap');
  const urls=new Set();
  for (const [,page] of maps) {
    const xml=await (await request(base+'sitemap.xml?page='+page)).text();
    for (const [,url,y,m,slug] of xml.matchAll(/<loc>(https:\/\/www\.espoo\.fi\/fi\/uutiset\/(\d{4})\/(\d\d)\/([^<]+))<\/loc>/g)) {
      const age=(Date.parse(week.start)-Date.parse(y+'-'+m+'-01'))/86400000;
      if (age>=0 && age<120 && /nuorisotil/.test(slug) && /joul|loma|vuodenvaih|paasiai/.test(slug)) urls.add(url);
    }
    if (xml.includes('/fi/tapahtumat/espooevents:') && !xml.includes('/fi/uutiset/')) break;
  }
  const rows=[];
  for (const url of urls) rows.push(...holidayEvents(await (await request(url)).text(),week,url));
  return rows;
}

// Older city feeds still reference pre-migration /app/uploads/ files.
// Match the current exhibition card by the official exhibition slug only.
export async function refreshMuseumPhotos(rows) {
  const base='https://www.helsinginkaupunginmuseo.fi/';
  const candidates=rows.filter(row=>row.image?.url.startsWith(base+'app/uploads/'));
  if (!candidates.length) return;
  const html=await (await request(base+'tapahtumat/')).text();
  const photos=new Map();
  for (const [,slug,card] of html.matchAll(/<a class="events-results__card" href="https:\/\/www\.helsinginkaupunginmuseo\.fi\/nayttely\/([\w-]+)\/">([\s\S]*?)<\/a>/g)) {
    const src=card.match(/<img[^>]+src="([^"]+)"/)?.[1];
    if (src?.startsWith(base+'wp-content/uploads/')) photos.set(slug,src);
  }
  for (const row of candidates) {
    const slug=row.infoUrls?.fi?.match(/^https:\/\/(?:www\.helsinginkaupunginmuseo\.fi|hakasalmenhuvila\.fi)\/nayttelyt?\/([\w-]+)\/?$/)?.[1];
    if (photos.has(slug)) {
      row.image={url:photos.get(slug),credit:'Helsingin kaupunginmuseo',license:null};
      row.infoUrls.fi=base+'nayttely/'+slug+'/';
    }
  }
}
