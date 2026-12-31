import test from 'node:test';
import assert from 'node:assert/strict';
import { activityWindow, localDate, normalize, deduplicate, safeUrl, scoreActivity, feeds } from './update-activities.mjs';
const week = activityWindow(new Date('2026-11-08T10:00:00Z'));
const event = {
  id: 'espooevents:test', name: { en: 'Family play', fi: 'Perheleikki' },
  description: { en: '<p>Free play for children and families.</p>' },
  start_time: '2026-11-09T08:00:00Z', end_time: '2026-11-09T09:00:00Z',
  event_status: 'EventScheduled', offers: [{ is_free: true }],
  location: { name: { en: 'Library' }, divisions: [{ type: 'muni', ocd_id: 'ocd-division/country:fi/kunta:espoo' }] }
};
const result = changes => normalize({ ...event, ...changes }, feeds[0], week, '2026-11-08T10:00:00Z');
test('collects today through the end of next week on every weekday', () => {
  assert.equal(week.start, '2026-11-08');
  assert.equal(week.days.length, 8);
  assert.equal(week.days.at(-1), '2026-11-15');
  for (let offset = 0; offset < 7; offset++) {
    const now = new Date(`2026-11-${String(9 + offset).padStart(2, '0')}T10:00:00Z`);
    const window = activityWindow(now);
    assert.equal(window.start, localDate(now));
    assert.equal(window.nextWeekStart, '2026-11-16');
    assert.equal(window.end, '2026-11-23');
    assert.ok(window.days.length >= 8 && window.days.length <= 14);
  }
  assert.equal(activityWindow(new Date('2026-12-27T10:00:00Z')).end, '2027-01-04');
  assert.equal(activityWindow(new Date('2026-03-29T10:00:00Z')).nextWeekStart, '2026-03-30');
  assert.equal(localDate('2026-11-08T23:30:00Z'), '2026-11-09');
});
test('classifies free, paid and unknown prices', () => {
  assert.equal(result({}).price.status, 'free');
  assert.equal(result({ offers: [] }).price.status, 'unknown');
  for (const offers of [[{ is_free: false }], [{ is_free: true }, { is_free: false }]]) assert.equal(result({ offers }).price.status, 'paid');
  const paid = result({ offers: [{ is_free: false, price: { fi: '12 €' }, info_url: { fi: 'https://example.com/tickets' } }] });
  assert.deepEqual(paid.price, { status: 'paid', text: { en: '12 €', fi: '12 €' }, url: 'https://example.com/tickets' });
  assert.ok(paid.score.reasons.some(reason => reason.key === 'pricedOffer'));
  const admission = result({ description: { en: 'Family workshop included in the museum ticket. Children play.' } });
  assert.equal(admission.price.status, 'paid');
  assert.equal(admission.price.note, 'admission');
  assert.ok(result({}).score.value > paid.score.value);
});
test('excludes cancelled, recurring containers, wrong dates and age ranges', () => {
  for (const change of [{ event_status: 'EventCancelled' }, { super_event_type: 'recurring' }, { sub_events: [{}] }, { start_time: '2026-11-16T08:00:00Z' }, { audience_max_age: -1 }, { audience_min_age: 16 }]) assert.equal(result(change), null);
  assert.ok(result({ audience_min_age: 3, audience_max_age: 5 }));
  assert.deepEqual(result({ audience_min_age: 9, audience_max_age: 9 }).ages, { min: 9, max: 9, confirmed: true });
  assert.deepEqual(result({ audience_min_age: 12, audience_max_age: 15 }).ages, { min: 12, max: 15, confirmed: true });
  assert.equal(result({}).ages.confirmed, false);
});
test('excludes school-only events and locations outside the chosen region', () => {
  assert.equal(result({ description: { en: 'Family theatre for daycare centers' } }), null);
  assert.equal(result({ name: { en: 'Saunalahti seniors evening' } }), null);
  assert.equal(result({ name: { en: 'Art class for adults' } }), null);
  assert.ok(result({ name: { en: 'Art workshop for teens' }, audience_min_age: 13, audience_max_age: 17 }));
  assert.ok(result({ name: { en: 'Seniors and children play together' } }));
  assert.equal(result({ location: { divisions: [{ type: 'muni', ocd_id: 'ocd-division/country:fi/kunta:turku' }] } }), null);
});
test('includes infant sessions with a bounded baby age group', () => {
  assert.deepEqual(result({ name: { fi: 'Vauvojen aamut' } }).ages, { min: 0, max: 1, confirmed: true });
  assert.ok(result({ name: { en: 'Baby morning' } }));
  assert.ok(result({ name: { fi: 'Vauvat ja taaperot' } }));
  assert.equal(result({ name: { fi: 'Temppurata pienille' } }).category, 'movement');
});
test('includes school-age activities and respects explicit description age ranges', () => {
  assert.equal(result({ name: { en: 'Manga and anime hobby for 3rd-6th graders' } }).ages.min, 9);
  assert.equal(result({ name: { fi: 'Kerho 3.-6.-luokkalaisille' } }).ages.min, 9);
  assert.ok(result({ description: { fi: 'Leikki 7-12-vuotiaille lapsille.' } }));
  assert.deepEqual(result({ description: { fi: 'Leikki 9-12-vuotiaille lapsille.' } }).ages, { min: 9, max: 12, confirmed: true });
  const activity = result({ description: { en: 'Free family play for 3-5 year-olds.' } });
  assert.deepEqual(activity.ages, { min: 3, max: 5, confirmed: true });
});
test('includes Espoo, Helsinki and Vantaa by municipality', () => {
  for (const city of ['espoo', 'helsinki', 'vantaa']) assert.equal(result({ location: { divisions: [{ type: 'muni', ocd_id: `ocd-division/country:fi/kunta:${city}` }] } }).city, city);
  assert.equal(result({ location: { divisions: [{ type: 'muni', ocd_id: 'ocd-division/country:fi/kunta:kauniainen' }] } }), null);
  assert.equal(result({}).areas, undefined);
});
test('scores are bounded and reward evidenced play, age and practical details', () => {
  const activity = result({ audience_min_age: 0, audience_max_age: 8, description: { en: 'Family exercise, no registration.' } });
  assert.equal(activity.score.value, 100);
  assert.equal(activity.dropIn, true);
  const quiet = scoreActivity({ ...activity, category: 'quiet', dropIn: false, ages: { confirmed: false } });
  assert.ok(quiet.value < activity.score.value);
  assert.ok(quiet.reasons.every(reason => reason.points > 0));
});
test('keeps official bilingual content, strips markup and rejects dangerous links', () => {
  const activity = result({ name: { fi: '<b>Perheleikki &amp; taide</b>' } });
  assert.equal(activity.title.fi, 'Perheleikki & taide');
  assert.equal(activity.title.en, undefined);
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(deduplicate([activity, activity]).length, 1);
  assert.match(activity.sourceUrls.fi, /espoo\.fi\/fi\/events\//);
});

import { helsinkiTime, vantaaEvents } from './sources.mjs';
test('parses age guidance separately from price and supervision conditions', () => {
  for (const [fi,min,max] of [['0–3 -v',0,3],['yli 1-vuotiaille',1,null],['alle 7-vuotiaille',null,6],['4–9 år',4,9],['alle 7-vuotiaat maksutta',null,null]]) {
    const {ages}=result({description:{fi}});
    assert.deepEqual([ages.min,ages.max],[min,max]);
  }
});
test('handles Helsinki time, including the spring gap', () => {
  assert.equal(helsinkiTime('2027-01-02 12:00:00'),'2027-01-02T10:00:00.000Z');
  assert.equal(helsinkiTime('2026-07-02 12:00:00'),'2026-07-02T09:00:00.000Z');
  assert.throws(()=>helsinkiTime('2026-03-29 03:30:00'));
});
test('overlap excludes exclusive midnight and events already over', () => {
  const prior={name:{en:'Family exhibition'},start_time:'2026-11-06T09:00:00Z'};
  assert.deepEqual(result({...prior,end_time:'2026-11-09T22:00:00Z'}).dates,['2026-11-08','2026-11-09']);
  assert.equal(result({...prior,end_time:'2026-11-07T22:00:00Z'}),null);
});
test('Vantaa uses scheduled sessions only and excludes unavailable dates', () => {
  const date={start:event.start_time,end:event.end_time};
  const page={_id:'demo',name:'Shakki',imageDesktop:'a'.repeat(64),locations:[{address:'Katu 1, Vantaa'}],globalContentCategories:['Kids and family'],
    event:{dates:[date,{...date,isCancelled:true},{...date,isSoldOut:true}]}};
  const rows=vantaaEvents([page,{...page,locations:[{address:'Turku'}]}]);
  assert.equal(rows.length,1);
  const a=normalize(rows[0],feeds[2],week,'2026-11-08');
  assert.equal(a.city,'vantaa');
  assert.equal(a.image.url,'https://localhub-oy.s3.eu-central-1.amazonaws.com/images/'+'a'.repeat(64));
  assert.equal(a.category,'games');
  assert.equal(a.sourceUrls.fi,'https://tapahtumat.vantaa.fi/fi-FI/page/demo');
});
test('matches multiple tags, distinguishes estimated venue and explicit outdoor sessions', () => {
  assert.equal(result({}).estimatedEnvironment,true);
  const a=result({description:{en:'Outdoor science workshop for adults and children. Registration required.'}});
  assert.equal(a.environment,'outdoor');
  assert.ok(a.tags.includes('science') && a.tags.includes('creative'));
  assert.ok(a.conditions.includes('required'));
});
test('merges complementary details and prefers live listings', () => {
  const a=result({name:{fi:'Perhe-peli'}});
  const b=result({name:{fi:'Perhe peli',en:'Family game'},event_registration_link:'https://example.com/signup'});
  const merged=deduplicate([a,b]);
  assert.equal(merged.length,1);
  assert.equal(merged[0].registrationUrl,b.registrationUrl);
  assert.equal(merged[0].title.en,b.title.en);
  assert.equal(deduplicate([{...a,stale:true},b])[0].stale,undefined);
});
test('keeps short evening events on their start day without expanding courses', () => {
  assert.deepEqual(result({end_time:'2026-11-09T22:15:00Z'}).dates,['2026-11-09']);
  assert.equal(result({end_time:'2027-01-09T12:00:00Z'}),null);
});
import {heurekaEvents} from './sources.mjs';
test('Heureka holiday and exception schedules override normal showtimes', () => {
  const html=`window.eventCalendarData = [{"nimi":"Physics","kuva":"//www.heureka.fi/show.jpg","kesto":20,"ajat":{"maanantai":["10.00"],"tiistai":["12.00"]}}];
  window.eventExceptionsData = [{"alkaa":"2026-11-09","paattyy":"2026-11-09","appliesToEvents":["Physics"],"ajat":{"maanantai":["15.30"]}}];
  window.disabledHolidays = ["2026-11-10"];`;
  const events=heurekaEvents(html,week);
  assert.equal(events.length,1);
  assert.equal(events[0].images[0].url,'https://www.heureka.fi/show.jpg');
  assert.equal(events[0].start_time,'2026-11-09T13:30:00.000Z');
  assert.equal(events[0].end_time,'2026-11-09T13:50:00.000Z');
});
test('source ages override inferred text and practical details survive short summaries', () => {
  const a=result({audience_min_age:8,short_description:{fi:'-'},description:{fi:'Perheille 3–6 v. Ilmoittaudu 7.11.2026 mennessä.'}});
  assert.equal(a.ages.max,null);
  assert.equal(a.ages.min,8);
  assert.equal(a.deadline,'7.11.2026');
  assert.match(a.description.fi,/Perheille/);
});
test('ticket brackets are not admission age limits', () => {
  const a=result({description:{fi:'Perhepäivä. Aikuiset 16 €, lapset 7–17 v. 7 €, alle 7-vuotiaat lapset 0 €.'}});
  assert.equal(a.ages.confirmed,false);
  assert.deepEqual(a.prices,{adult:'16 €',child:'7 €'});
  assert.equal(a.price.status,'paid');
});
test('a range remains valid when an adult accompanies children', () => {
  const a=result({description:{fi:'0-3 -v vauvoille ja taaperoille oman aikuisen kanssa. Vapaa pääsy!'}});
  assert.deepEqual(a.ages,{min:0,max:3,confirmed:true});
  assert.ok(a.conditions.includes('guardian'));
});

import { museumHours, luxEvents, holidayEvents } from './sources.mjs';

test('accepts dated reschedules, museum open days and all ages without admitting cancellations',()=>{
  const plain={name:{fi:'Konsertti'},description:{}};
  assert.ok(result({...plain,no_age_limit:true,event_status:'EventRescheduled'}));
  assert.ok(result({...plain,name:{fi:'Koulumuseo Lagstad on avoinna'}}));
  assert.ok(result({...plain,description:{fi:'Ikärajaton'}}));
  assert.equal(result({...plain,no_age_limit:true,event_status:'EventCancelled'}),null);
  assert.equal(result({...plain,no_age_limit:true,audience_min_age:18}),null);
  assert.equal(result(plain),null);
});

test('a source photo can lack photographer and licence, but a missing photo stays absent',()=>{
  const photo=result({images:[{url:'javascript:bad'},{url:'https://example.org/1.jpg'}]});
  assert.deepEqual(photo.image,{url:'https://example.org/1.jpg',credit:feeds[0].name,license:null});
  const empty=result({});
  assert.equal(empty.image,null);
  assert.deepEqual(deduplicate([empty,photo])[0].image,photo.image);
});

test('museum exceptions override regular hours, including closures',()=>{
  const html='<p>ma–pe 11–19</p><p>la–su 11–17</p><h3>Poikkeusaukioloajat</h3><p>01.01. uudenvuodenpäivä, suljettu</p><p>06.01. loppiainen, 11–17</p>';
  assert.equal(museumHours(html,'2027-01-01'),'');
  assert.equal(museumHours(html,'2027-01-02'),'11:00–17:00');
  assert.equal(museumHours(html,'2027-01-06'),'11–17');
});

test('festival dates span new year without repeating into the next season',()=>{
  const html='<h1>Lux Helsinki 30.12.2026–6.1.2027</h1><p>Teokset ovat avoinna klo 17–22.</p>';
  const rows=luxEvents(html,{days:['2026-12-29','2026-12-31','2027-01-06','2027-01-07']},'https://luxhelsinki.fi/');
  assert.deepEqual(rows.map(x=>x.start_time),['2026-12-31T15:00:00.000Z','2027-01-06T15:00:00.000Z']);
  assert.equal(rows[0].images,undefined);
});

test('holiday bulletin uses the games interval and separates grade-specific shifts',()=>{
  const html='<p><strong>Pointti (pelien ikärajat 12- 20 v)</strong></p><ul><li>2.1.Kirjasto auki klo 10-18. Pelit auki klo 11-17.30</li></ul>'+
    '<p><strong>Suvela</strong></p><ul><li>2.1. klo 14–16, 3.lk-6.lk ja klo 17–21, 7.lk- 17 v.</li></ul>';
  const rows=holidayEvents(html,{days:['2027-01-02']},'https://www.espoo.fi/fi/uutiset/2026/11/test');
  assert.equal(rows.length,3);
  assert.equal(rows[0].start_time,'2027-01-02T09:00:00.000Z');
  assert.equal(rows[0].audience_min_age,12);
  assert.notEqual(rows[1].name.fi,rows[2].name.fi);
});
