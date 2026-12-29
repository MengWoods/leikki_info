import { convert } from 'html-to-text';
import { helsinkiTime } from './sources.mjs';
import { usualHours } from './occurrences.mjs';

// Only fetch known public schedules. Event-supplied links never determine request destinations.
const pages = {
  'tprek:21053':'https://tahto.com/tule-meille/',
  'tprek:20404':'https://www.espoo.fi/fi/nayttelykeskus-weegeen-liput-ja-aukioloajat',
  'tprek:30092':'https://www.helsinki.fi/fi/tiedemuseo-liekki/tule-meille/aukioloajat-ja-paasymaksut',
  'tprek:21431':'https://www.espoo.fi/fi/lasten-kulttuurikeskus-auroran-yhteystiedot-ja-henkilokunta',
  'tprek:78722':'https://makasiinicontemporary.com/contact/',
  'tprek:59273':'https://www.galleriakookos.fi/ottaa-yhteytta-contact/',
  'tprek:20444':'https://ateneum.fi/aukioloajat-ja-liput/',
  'tprek:8675':'https://www.hamhelsinki.fi/kavijalle/aukioloajat/',
  'tprek:20861':'https://kiasma.fi/liput-aukiolo-ja-saapuminen/',
  'tprek:20465':'https://sinebrychoffintaidemuseo.fi/aukiolo-liput-ja-saapuminen/',
  'tprek:20528':'https://www.villagyllenberg.fi/besok/liput-aukiolo',
  'tprek:20930':'https://teatterimuseo.fi/info/aukioloajat/'
};
const digits = n => String(n).padStart(2,'0');
const days = ['sunnuntai','maanantai','tiistai','keskiviikko','torstai','perjantai','lauantai'];
const short = ['su','ma','ti','ke','to','pe','la'];
function weekdays(text) {
  return text.toLowerCase().replace(/maanantai|tiistai|keskiviikko|torstai|perjantai|lauantai|sunnuntai/g,
    name=>short[days.indexOf(name)]+' ').replace(/\b(ma|ti|ke|to|pe|la|su)(?=\d|suljettu)/g,'$1 ')
    .replace(/(\d)\. (\d\d)\b/g,'$1.$2').replace(/\s+/g,' ');
}
function weekly(text,date) {
  return usualHours({date,description:{fi:weekdays(text)}});
}
const interval = /(\d{1,2})(?:[.:](\d\d))?\s*[-–]\s*(\d{1,2})(?:[.:](\d\d))?/;
function readRange(raw) {
  const match=raw.match(interval);
  if (!match) return;
  const [,h,m='00',end,min='00']=match;
  const from=digits(h)+':'+m, to=digits(end)+':'+min;
  if (from<to && +end<24 && +m<60 && +min<60) return from+'–'+to;
}

// null means explicitly closed. Undefined means that a lower-priority source may help.
export function datedHours(text,date) {
  const [year,month,day]=date.split('-').map(Number);
  for (const [,d,m,y,d2,m2,y2] of text.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\s*[-–]\s*(?:ma|ti|ke|to|pe|la|su)?\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\s*suljettu/gi)) {
    if (date>=y+'-'+digits(m)+'-'+digits(d) && date<=y2+'-'+digits(m2)+'-'+digits(d2)) return null;
  }
  const marker=new RegExp('(?:^|[^\\d.])0?'+day+'\\.0?'+month+'\\.(?:'+year+'|(?!\\d{4}))\\s*(?:klo\\s*)?(suljettu|'+interval.source+')','gi');
  for (const match of text.matchAll(marker)) {
    if (/suljettu/i.test(match[1])) return null;
    const value=readRange(match[1]);
    if (value) return value;
  }
  for (const [,d,m,d2,m2] of text.matchAll(/\b(\d{1,2})\.(\d{1,2})\.\s*[-–]\s*(?:ma|ti|ke|to|pe|la|su)?\s*(\d{1,2})\.(\d{1,2})\.\s*suljettu/gi)) {
    if (within(date,+d,+m,+d2,+m2)) return null;
  }
}
function within(date,d,m,d2,m2) {
  const n=Number(date.slice(5).replace('-','')), start=m*100+d, end=m2*100+d2;
  return start<=end ? n>=start && n<=end : n>=start || n<=end;
}
export function seasonalHours(text,date) {
  const block=text.match(/Aukioloajat:\s*\*?(.+?)Viimeinen sisäänpääsy/i)?.[1];
  if (!block) return;
  const [regular,exceptions='']=block.split(/Poikkeukset:/i);
  const exception=datedHours(exceptions,date);
  if (exception!==undefined) return exception;
  for (const [,d,m,d2,m2,schedule] of regular.matchAll(/(\d{1,2})\.(?:(\d{1,2})\.)?\s*[–-]\s*(\d{1,2})\.(\d{1,2})\.\s*([^*]+)/g)) {
    if (within(date,+d,+(m||m2),+d2,+m2)) return weekly(schedule,date) || undefined;
  }
}
export function venueHours(text,date,id,title='') {
  if (id==='tprek:20404' && /mauri kunnas/i.test(title) && /mauri kunnas\s*-näyttely on suljettu remontin/i.test(text)) return null;
  if (id==='tprek:30092') text=text.split(/Observatorio AUKIOLOAJAT/i)[1] || '';
  if (id==='tprek:21053') text=text.split(/poikkeavat aukioloajat näyttelyt/i)[1]?.split(/kirjasto ja arkisto/i)[0] || '';
  if (id==='tprek:21431' && new Date(date).getUTCDay()===0 && /avoinna ma-pe klo .*?lauantaisin/i.test(text)) return null;
  if (id==='tprek:59273' && /closed for public holiday/i.test(text) && /-(01-01|01-06|05-01|12-06|12-25|12-26)$/.test(date)) return null;
  if (id==='tprek:78722') {
    const [,,day]=date.split('-').map(Number);
    const name=new Date(date).toLocaleString('en-US',{month:'short',timeZone:'UTC'});
    const special=text.match(new RegExp(name+' '+day+'(?:, '+date.slice(0,4)+')?: (Closed|'+interval.source+')','i'));
    if (special) return /closed/i.test(special[1]) ? null : readRange(special[1]);
    if (/From January 2027: Wed – Fri .*?Sat – Sun/i.test(text) && date>='2027-01-01' && new Date(date).getUTCDay()===2) return null;
    return;
  }
  const exception=datedHours(text,date);
  if (exception!==undefined) return exception;
  const [year,month,day]=date.split('-').map(Number);
  const closure=text.match(/museo on suljettu\s*:?(.+?)(?:poikkeavat|lyhennetyt|aukioloajat|haku|$)/i)?.[1];
  if (closure && new RegExp('\\b0?'+day+'\\.0?'+month+'\\.'+year+'\\b').test(closure)) return null;
  const regular=weekdays(text).match(/(?:aukioloajat|avoinna)\s*(?:näyttelyt avoinna\s*)?\*?\s*(?=(?:ma|ti|ke|to|pe|la|su)\b)(.{0,135})/i)?.[1];
  if (!regular) return;
  const dayName=short[new Date(date).getUTCDay()];
  if (new RegExp('\\b'+dayName+'(?:n[a-z]+)? suljettu').test(regular)) return null;
  const range=weekly(regular,date);
  if (range) return range;
  // A complete weekly list of visiting days excludes the remaining days.
  if (/keskiviikko.*torstai.*lauantai.*sunnuntai.*museo suljettu/i.test(text)) return null;
}
export function haukiHours(item) {
  const times=item?.times || [];
  if (times.length && times.every(t=>['closed','with_reservation'].includes(t.resource_state))) return null;
  const open=times.filter(t=>t.resource_state==='open' && !t.full_day && !t.end_time_on_next_day && t.start_time && t.end_time);
  if (open.length===1) return readRange(open[0].start_time.slice(0,5)+'–'+open[0].end_time.slice(0,5));
}

async function download(url,html=false) {
  try {
    const response=await fetch(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
    if (!response.ok) throw Error('HTTP '+response.status);
    if (!html) return await response.json();
    return convert(await response.text(),{wordwrap:false,selectors:[{selector:'a',options:{ignoreHref:true}},{selector:'img',format:'skip'}]}).replace(/\s+/g,' ');
  } catch (error) {
    console.warn('Hours unavailable',url,error.message);
    return html ? '' : [];
  }
}
export async function enrichHours(rows,week) {
  const requests=new Map();
  function get(url,html) {
    if (!requests.has(url)) requests.set(url,download(url,html));
    return requests.get(url);
  }
  for (const row of rows) {
    if (!row.longEvent || row.stale) continue;
    const id=row.placeId, body=row.scheduleText || '';
    delete row.scheduleText;
    const hauki=/^tprek:\d+$/.test(id) ? 'https://hauki.api.hel.fi/v1/resource/'+id+'/opening_hours/?start_date='+week.start+'&end_date='+week.days.at(-1) : '';
    const seasonal=row.infoUrls?.fi==='https://tutankhamunexperience.fi/';
    const url=seasonal ? row.infoUrls.fi : pages[id];
    const [calendar,html]=await Promise.all([hauki ? get(hauki,false) : [],url ? get(url,true) : '']);
    row.openingHours={};
    const schedule=body.match(/(?:joulun )?aukioloajat:\s*(.+?)(?:opastuksille|$)/i)?.[1];
    for (const date of row.dates) {
      let value=schedule ? datedHours(schedule,date) : undefined;
      let kind='event', source=row.sourceUrls.fi;
      if (value===undefined && html) {
        value=seasonal ? seasonalHours(html,date) : venueHours(html,date,id,row.title.fi);
        source=url;
        kind=seasonal ? 'event' : 'venue';
      }
      const municipal=haukiHours(Array.isArray(calendar) && calendar.find(d=>d.date===date));
      if (value===undefined && municipal!==undefined) {
        const published=weekly(body,date);
        value=municipal && published && published!==municipal && !/-(01-01|01-06|12-31)$/.test(date) ? published : municipal;
        kind=published && value!==municipal ? 'usual' : 'venue';
        source=kind==='usual' ? row.sourceUrls.fi : hauki;
      }
      if (value===undefined) {
        value=weekly(body,date) || undefined;
        kind='usual';
        source=row.sourceUrls.fi;
      }
      if (value===null) row.openingHours[date]=null;
      else if (value) {
        const [start,end]=value.split('–').map(t=>helsinkiTime(date+' '+t+':00'));
        row.openingHours[date]={start,end,kind,source};
      }
    }
  }
}
