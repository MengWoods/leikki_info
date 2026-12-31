import { occurrences } from './occurrences.mjs';
import { enrichHours } from './opening-hours.mjs';
import { extraFeeds, refreshMuseumPhotos } from './sources.mjs';
import { details, parseAge } from './details.mjs';
import translations from './titles.json' with { type: 'json' };
import { convert } from 'html-to-text';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const feeds = [
  { id: 'espoo', name: 'City of Espoo', base: 'https://api.espoo.fi/events/v1/' },
  { id: 'helsinki', name: 'Linked Events (Helsinki, Espoo, Vantaa)', base: 'https://api.hel.fi/linkedevents/v1/', params: { division: 'espoo,helsinki,vantaa' } },
  ...extraFeeds
];
export const cities = ['espoo', 'helsinki', 'vantaa'];
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki', year: 'numeric', month: '2-digit', day: '2-digit' });
export function localDate(value) {
  const parts = Object.fromEntries(dateFormatter.formatToParts(new Date(value)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function activityWindow(now = new Date()) {
  const date = new Date(`${localDate(now)}T12:00:00Z`);
  const end = new Date(date);
  end.setUTCDate(end.getUTCDate() + (8 - (end.getUTCDay() || 7)) + 7);
  const nextWeekStart = new Date(end);
  nextWeekStart.setUTCDate(nextWeekStart.getUTCDate() - 7);
  const count = Math.round((end - date) / 86400000);
  const days = Array.from({ length: count }, (_, offset) => {
    const day = new Date(date);
    day.setUTCDate(day.getUTCDate() + offset);
    return day.toISOString().slice(0, 10);
  });
  return { start: days[0], end: end.toISOString().slice(0, 10), nextWeekStart: nextWeekStart.toISOString().slice(0, 10), days };
}
const plain = value => convert(value || '', { wordwrap: false, selectors: [{ selector: 'a', options: { ignoreHref: true } }, { selector: 'img', format: 'skip' }] }).replace(/\s+/g, ' ').trim();
const multilingual = value => Object.fromEntries(['en', 'fi'].map(language => [language, plain(value?.[language])]).filter(([, text]) => text));
export function safeUrl(value) {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}
const feeText = /(sisäänpääsymaksu|pääsymaksu|admission fee|entrance fee|museon pääsylip|museum ticket|pääsylipu)/i;
const freeText = /(vapaa pääsy|free admission|free entry|maksuton|free of charge)/i;
export function priceOf(event, text) {
  const offers = event.offers || [];
  const pick = field => Object.fromEntries(['en', 'fi'].map(language => [language, offers.map(offer => plain(offer[field]?.[language] || offer[field]?.fi || offer[field]?.en)).filter(Boolean).join(' / ')]).filter(([, value]) => value));
  const url = offers.map(offer => safeUrl(offer.info_url?.fi || offer.info_url?.en || Object.values(offer.info_url || {})[0])).find(Boolean) || null;
  if (offers.length && offers.every(offer => offer.is_free === true)) {
    if (feeText.test(text) && !freeText.test(text)) return { status: 'paid', text: {}, url, note: 'admission' };
    return { status: 'free', text: {}, url: null };
  }
  if (offers.some(offer => offer.is_free === false)) return { status: 'paid', text: pick('price'), url };
  return { status: 'unknown', text: {}, url: null };
}
export function scoreActivity(activity) {
  const price = activity.price?.status ?? 'free';
  const reasons = [];
  if (price === 'free') reasons.push({ key: 'freeSource', points: 30 });
  else if (price === 'paid' && Object.keys(activity.price.text || {}).length) reasons.push({ key: 'pricedOffer', points: 20 });
  reasons.push({ key: activity.category, points: { movement: 30, play: 25, creative: 20, quiet: 15 }[activity.category] ?? (activity.category === 'other' ? 10 : 20) });
  if (activity.ages.confirmed) reasons.push({ key: 'knownAge', points: 15 });
  const minutes = (new Date(activity.end) - new Date(activity.start)) / 60000;
  if (activity.end && minutes >= 30 && minutes <= 120) reasons.push({ key: 'duration', points: 10 });
  if (activity.dropIn) reasons.push({ key: 'dropIn', points: 10 });
  if (Object.values(activity.venue).some(Boolean)) reasons.push({ key: 'knownVenue', points: 5 });
  return { value: reasons.reduce((total, reason) => total + reason.points, 0), reasons };
}
export function normalize(event, feed, week, checkedAt) {
  if (!event.start_time || event.deleted || !['EventScheduled','EventRescheduled'].includes(event.event_status) || event.super_event_type || event.sub_events?.length) return null;
  if (!Number.isFinite(Date.parse(event.start_time)) || (event.end_time && !(Date.parse(event.end_time)>Date.parse(event.start_time)))) return null;
  const firstDay = localDate(event.start_time);
  const date = firstDay < week.start && event.end_time && localDate(Date.parse(event.end_time)-1) >= week.start ? week.start : firstDay;
  if (!week.days.includes(date)) return null;
  const title = multilingual(event.name);
  if (!title.fi && !title.en) return null;
  const description = { ...multilingual(event.description), ...Object.fromEntries(Object.entries(multilingual(event.short_description)).filter(([,v])=>v!=='-')) };
  const fullText = plain(Object.values(event.description || {}).join(' '));
  const text = `${Object.values(title).join(' ')} ${Object.values(description).join(" ")} ${fullText}`.toLowerCase();
  const titleText = Object.values(title).join(' ');
  const babyOnly = /(vauva|vauvo|babies|baby|infant)/i.test(titleText) && !/(taapero|toddler|sisar|sibling|perhe|family)/i.test(titleText);
  if (/(senior|seniori|senpp|ikäihmi|eläkeläi|older adults)/i.test(titleText) && !/(perhe|family|families|laps|children|kids)/i.test(titleText)) return null;
  if (/(homework club|läksykerho)/i.test(titleText)) return null;
  const grade = titleText.match(/(?:([1-9])(?:st|nd|rd|th)?\s*[-\u2013]\s*[1-9](?:st|nd|rd|th)?\s*(?:graders|grades)|grades?\s*([1-9])|([1-9])\.?\s*[-\u2013]\s*[1-9]\.?\s*[- ]?luokk)/i);
  const place = event.location || {};
  const city = place.divisions?.find(division => division.type === 'muni')?.ocd_id?.split(':').at(-1);
  if (!cities.includes(city)) return null;
  if (/(päiväkotiryhmille|vain päiväk|päiväkodeille|daycare cent(?:er|re)s|school groups only|vapaaehtoisten koulutus|volunteer training)/i.test(text)) return null;
  if (/aikuisille|for adults/i.test(titleText) && !/perhe|laps|famil|children|nuor|youth/i.test(titleText)) return null;
  if (/vain aikuisille|adults only|peruttu:|cancelled:/i.test(text)) return null;
  const [low,high] = parseAge(text);
  const ageFromSource = event.audience_min_age != null || event.audience_max_age != null || event.no_age_limit === true;
  const gradeMinimum = grade ? Number(grade.slice(1).find(Boolean)) + 6 : null;
  const minimum = event.audience_min_age == null ? (ageFromSource ? null : low ?? (babyOnly ? 0 : gradeMinimum)) : Number(event.audience_min_age);
  const maximum = event.audience_max_age == null ? (ageFromSource ? null : high ?? (babyOnly ? 1 : null)) : Number(event.audience_max_age);
  if (minimum !== null && maximum !== null && minimum > maximum) return null;
  if ((minimum !== null && minimum >= 16) || (maximum !== null && maximum < 0)) return null;
  const openMuseum = /museo|museum/i.test(titleText+' '+Object.values(place.name || {}).join(' ')) &&
    /avoinna|avoimet ovet|avoin päivä|open day|open house|öppet hus/i.test(text);
  const publicGarden = /talvipuutarha|winter garden/i.test(titleText) && /aukioloajat|opening hours/i.test(text);
  const family = publicGarden || openMuseum || event.no_age_limit === true || event.family || /alle (?:1[0-8]|[1-9])[- ]?v.{0,16}(?:ilmais|maksut|vapaa pääsy)/i.test(text) || /(kaikenikäis|kaiken ikäis|ikärajaton|för alla åldrar|suitable for everyone|kaikentasoisille ja -ikäisille|all ages|alla åldrar|barnfamil|pelipäiv|koululaisille|perhe|family|families|laps|children|kids|leikki|playground|taapero|toddler|vauva|vauvo|baby|babies|satutuokio|story.?time)/i.test(text);
  if (!family && minimum === null && maximum === null) return null;
  const info = details(text,titleText,Object.values(place.name || {}).join(' '));
  if (feed.id==='heureka' && !info.tags.includes('science')) info.tags=['science',...info.tags.filter(k=>k!=='other')];
  const category = info.tags.includes('movement') && info.tags[0]==='play' ? 'movement' : info.tags[0];
  const translatedTitle = !title.en && Object.hasOwn(translations,title.fi) ? translations[title.fi] : undefined;
  const longEvent = Date.parse(event.end_time)-Date.parse(event.start_time) >= 86400000;
  const lastDay = longEvent ? localDate(Date.parse(event.end_time)-1) : firstDay;
  // A term-long course is not evidence of daily sessions.
  if (lastDay!==firstDay && !/näyttely|exhibition|utställning|esillä .{0,80}(veistoksia|maalauksia|valokuvia)/i.test(text)) return null;
  const dates = week.days.filter(day => day>=firstDay && day<=lastDay);
  if (!dates.length) return null;
  const sourceUrl = feed.id === 'espoo' ? `https://www.espoo.fi/en/events/${event.id}` : `https://tapahtumat.hel.fi/en/events/${event.id}`;
  const images = event.images || [];
  const image = images.find(item => safeUrl(item?.url));
  const activity = {
    id: event.id, city, date, start: event.start_time, end: event.end_time,
    title, translatedTitle, description, category, ...info, dates, longEvent,
    ...(longEvent ? {placeId:place.id, scheduleText:plain(event.description?.fi)} : {}), price: event.admission ? {status:'paid',note:'admission',text:{}} : priceOf(event, text),
    dropIn: /(ei (?:tarvitse )?(?:ennakko)?ilmoittautumis|ilman (?:ennakko)?ilmoittautumis|no (?:advance )?(?:registration|booking)|without (?:advance )?(?:registration|booking))/i.test(text),
    ageAdvice: /ikäsuositus|recommended age|suositellaan/i.test(text),
    ages: { min: minimum, max: maximum, confirmed: minimum !== null || maximum !== null || event.no_age_limit === true || /sopii kaikenikäisille|for all ages|kaikentasoisille ja -ikäisille/.test(text) },
    venue: multilingual(place.name), address: multilingual(place.street_address),
    languages: (event.in_language || []).map(item => item['@id']?.match(/language\/([^/]+)/)?.[1]).filter(Boolean),
    registrationUrl: safeUrl(event.event_registration_link || event.registration?.enrolment_url),
    infoUrls: Object.fromEntries(Object.entries(event.info_url || {}).map(([language, url]) => [language, safeUrl(url)]).filter(([, url]) => url)),
    sourceUrls: safeUrl(event.official) ? {fi:safeUrl(event.official),en:safeUrl(event.official)} : { en: sourceUrl, fi: sourceUrl.replace('/en/', '/fi/') },
    source: feed.name, checkedAt,
    image: image ? { url: safeUrl(image.url), credit: [image.photographer_name?.trim(), feed.name].filter(Boolean).join(" / "), license: image.license || null } : null
  };
  if (/ei vaadi (?:ennakko)?ilmoittautumista|registration is not required/i.test(text)) activity.dropIn=true;
  if (!activity.dropIn && /ilmoittaudu|ilmoittautuminen vaaditaan|registration required|ennakkoilmoittautuminen pakollinen/.test(text)) activity.conditions.push('required');
  if (activity.price.status==='unknown' && /vapaa pääsy|free admission|maksuton tapahtuma/.test(text) && !feeText.test(text)) activity.price.status='free';
  if (activity.price.status==='free' && activity.conditions.some(k=>['materials','admission'].includes(k))) activity.price.status='unknown';
  const prices = {};
  for (const [key,pattern] of Object.entries({
    child:/(?:lapset|children)(?:\s+\d{1,2}[-–]\d{1,2}\s*v\.?)?\s*:?\s*(\d+(?:[.,]\d+)?\s*€)/i,
    adult:/(?:aikuiset|adults)\s*:?\s*(\d+(?:[.,]\d+)?\s*€)/i,
    family:/(?:perhelippu|family ticket)\s*:?\s*(\d+(?:[.,]\d+)?\s*€)/i
  })) {
    const price=text.match(pattern)?.[1];
    if (price) prices[key]=price;
  }
  if (Object.keys(prices).length) {
    activity.prices=prices;
    if (Object.values(prices).some(p=>parseFloat(p.replace(',','.'))>0)) activity.price.status='paid';
  }
  activity.practical = multilingual(Object.fromEntries(['en','fi'].map(lang=>[lang,
    plain(event.description?.[lang] || event.short_description?.[lang]).replace(/\bv\.\s+(?=(?:ilmais|maksut|vapaa|\d+\s*€))/gi,'v ').split(/(?<=[.!?])\s+/).filter(line=>/€|ilmoitta|register|registration|varuste|equipment|kirjastokort|pääsylip|huoltaj|materiaalimaksu/i.test(line)).join(' ').slice(0,480)])));
  const deadline=text.match(/(?:ilmoittaudu|ilmoittautuminen|register by|registration closes)[^.!?]{0,40}?(\d{1,2}\.\d{1,2}\.(?:\d{4})?)\s*(?:mennessä|viimeistään|klo|by)/i);
  if (deadline) activity.deadline=deadline[1];
  return { ...activity, score: scoreActivity(activity) };
}
export function deduplicate(events) {
  const found = new Map();
  for (const event of events) {
    const canonical = value => value.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const venue = canonical(event.venue.fi || event.venue.en || event.address.fi || event.id).replace(/^emma espoon modernin taiteen museo$/, 'emma');
    const key = [Date.parse(event.start),event.city,canonical(event.title.fi || event.title.en),venue].join('|');
    const old = found.get(key);
    if (!old || (old.stale && !event.stale)) { found.set(key,event); continue; }
    if (event.stale) continue;
    const merged = {...old, image:old.image || event.image || null, alsoListedBy:[...new Set([...(old.alsoListedBy || []),event.source])].filter(name=>name!==old.source), registrationUrl:old.registrationUrl || event.registrationUrl,
      price:old.price.status==='unknown' ? event.price : old.price,
      ages:old.ages.confirmed ? old.ages : event.ages,
      tags:[...new Set([...(old.tags || [old.category]),...(event.tags || [event.category])])],
      languages:[...new Set([...old.languages,...event.languages])],
      conditions:[...new Set([...(old.conditions || []),...(event.conditions || [])])]};
    for (const field of ['title','description','address','infoUrls','practical']) merged[field]={...event[field],...old[field]};
    found.set(key,{...merged,score:scoreActivity(merged)});
  }
  return [...found.values()].sort((first, second) => first.date.localeCompare(second.date)
    || first.start.localeCompare(second.start));
}
async function collect(feed, week, checkedAt) {
  if (feed.read) {
    const rows = await feed.read(feed.base,week);
    return {raw:rows.length,activities:rows.map(row=>normalize(row,feed,week,checkedAt)).filter(Boolean)};
  }
  let raw=0;
  const first = new URL('event/', feed.base);
  first.search = new URLSearchParams({ start: week.start, end: week.end, include: 'location', page_size: '100', format: 'json', ...feed.params });
  let next = first.href;
  const activities = [];
  let pages = 0;
  while (next) {
    if (++pages > 100) throw new Error('Pagination exceeded safe limit');
    const response = await fetch(next, { signal: AbortSignal.timeout(45000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload.data)) throw new Error('Unexpected event response');
    raw+=payload.data.length;
    for (const event of payload.data) {
      const activity = normalize(event, feed, week, checkedAt);
      if (activity) activities.push(activity);
    }
    if (payload.meta?.next) {
      const page = new URL(payload.meta.next);
      const canonical = new URL('event/', feed.base);
      canonical.search = page.search;
      next = canonical.href;
    } else next = null;
  }
  return { activities, pages, raw };
}
export async function update(now = new Date()) {
  const week = activityWindow(now);
  const checkedAt = now.toISOString();
  const target = new URL('../data/activities.json', import.meta.url);
  let previous = { activities: [], sources: [] };
  try { previous = JSON.parse(await readFile(target, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const activities = [];
  const sources = [];
  for (const feed of feeds) {
    try {
      const result = await collect(feed, week, checkedAt);
      if (!result.raw && (!feed.read || feed.id==='vantaa')) throw Error('Empty municipal response');
      activities.push(...result.activities);
      sources.push({ id: feed.id, name: feed.name, url: feed.base, status: 'ok', checkedAt, raw:result.raw, rejected:result.raw-result.activities.length, count: result.activities.length });
      console.log(`${feed.name}: ${result.activities.length} activities (${result.raw} records)`);
    } catch (error) {
      const retained = previous.schemaVersion === 3 ? previous.activities.filter(activity => (activity.source === feed.name || activity.alsoListedBy?.includes(feed.name)) && (activity.dates || [activity.date]).some(day=>week.days.includes(day))).map(activity => ({ ...activity, stale: true })) : [];
      activities.push(...retained);
      sources.push({ id: feed.id, name: feed.name, url: feed.base, status: 'failed', checkedAt: previous.sources.find(source => source.id === feed.id)?.checkedAt || null, error: error.message, count: retained.length });
      console.error(`${feed.name}: ${error.message}`);
    }
  }
  if (sources.every(source => source.status === 'failed') || !activities.length) throw new Error('No usable feed data; previous snapshot was left unchanged');
  const payload = { schemaVersion: 3, generatedAt: checkedAt, week, sources, activities: deduplicate(activities) };
  const rows=payload.activities;
  await enrichHours(rows,week);
  try { await refreshMuseumPhotos(rows); }
  catch (error) { console.warn('Museum images unavailable:',error.message); }
  const count=fn=>rows.filter(fn).length;
  const byCity=Object.fromEntries(cities.map(city=>[city,count(x=>x.city===city)]));
  const warnings=cities.filter(city=>!byCity[city]).map(city=>'No listings in '+city);
  for (const source of sources) {
    const before=previous.sources.find(s=>s.id===source.id)?.count;
    if (before>=10 && source.count<before/4) warnings.push(source.name+' volume down over 75%');
  }
  for (const source of sources) {
    source.primary=count(x=>x.source===source.name);
    source.uniqueTitles=new Set(rows.filter(x=>x.source===source.name).map(x=>x.title.fi || x.title.en)).size;
  }
  const cards=occurrences(rows,[],null,week.start);
  const unknownTime=cards.filter(a=>a.multiDay).length;
  const visitDays=cards.filter(a=>a.visit).length;
  if (unknownTime) warnings.push(unknownTime+' daily listings without hours');
  payload.quality={byCity,visitDays,unknownTime,duplicates:activities.length-rows.length,missingAge:count(x=>!x.ages.confirmed),
    estimatedEnvironment:count(x=>x.estimatedEnvironment),missingEnvironment:count(x=>x.environment==='unknown'),missingEnglish:count(x=>!x.title.en && !x.translatedTitle),
    unknownPrice:count(x=>x.price.status==='unknown'),stale:count(x=>x.stale),warnings};
  console.log(payload.quality);
  await mkdir(new URL('../data/', import.meta.url), { recursive: true });
  const temporary = new URL('../data/activities.json.tmp', import.meta.url);
  await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`);
  await rename(temporary, target);
  console.log(`Saved ${payload.activities.length} activities for ${week.start} to ${week.days.at(-1)}`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await update(process.env.NOW ? new Date(process.env.NOW) : new Date());
}
