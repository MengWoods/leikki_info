import test from 'node:test';
import assert from 'node:assert/strict';
import { datedHours, seasonalHours, venueHours, haukiHours } from './opening-hours.mjs';
import { occurrences } from './occurrences.mjs';

test('dated holiday visits ignore tours and cross-year closures override normal days',()=>{
  const text='Ti 29.12. klo 10-17 (Opastus klo 13) To 31.12. – Pe 1.1. SULJETTU La 2.1. klo 10-17';
  assert.equal(datedHours(text,'2026-12-29'),'10:00–17:00');
  assert.equal(datedHours(text,'2026-12-31'),null);
  assert.equal(datedHours(text,'2027-01-01'),null);
  assert.equal(datedHours(text,'2027-01-02'),'10:00–17:00');
  assert.equal(datedHours('1.1.2026 suljettu','2027-01-01'),undefined);
  assert.equal(datedHours('ti 22.12.2026 – pe 1.1.2027 suljettu','2026-12-30'),null);
});

test('exhibition exceptions take priority over the applicable seasonal range',()=>{
  const text='Aukioloajat: * 26.12.–6.1. ma–la 10–19, su 10–18 * 7.–22.1. ti–pe 12–19 Poikkeukset: 31.12. 10–16, 1.1. 12–18 * Viimeinen sisäänpääsy: 1 h';
  assert.equal(seasonalHours(text,'2026-12-31'),'10:00–16:00');
  assert.equal(seasonalHours(text,'2027-01-01'),'12:00–18:00');
  assert.equal(seasonalHours(text,'2027-01-03'),'10:00–18:00');
  assert.equal(seasonalHours(text,'2027-01-07'),'12:00–19:00');
});

test('normal weekday hours, holiday override and renovation closure',()=>{
  const text='AUKIOLOAJAT * Tiistai10–18 * Keskiviikko–Torstai10–20 * MaanantaiSuljettu * 31.12.2026 klo 10–17';
  assert.equal(venueHours(text,'2026-12-30'),'10:00–20:00');
  assert.equal(venueHours(text,'2026-12-31'),'10:00–17:00');
  assert.equal(venueHours(text,'2027-01-04'),null);
  assert.equal(venueHours('Mauri Kunnas -näyttely on suljettu remontin vuoksi','2027-01-05','tprek:20404','Mauri Kunnas -näyttely'),null);
});
test('do not span lunch closures or present reservation-only access as public hours',()=>{
  const period={resource_state:'open',start_time:'09:00:00',end_time:'12:00:00'};
  assert.equal(haukiHours({times:[period]}),'09:00–12:00');
  assert.equal(haukiHours({times:[period,{...period,start_time:'14:00:00',end_time:'17:00:00'}]}),undefined);
  assert.equal(haukiHours({times:[{resource_state:'with_reservation'}]}),null);
  assert.equal(haukiHours({times:[]}),undefined);
});
test('daily visit times preserve saved IDs, drop closed days and leave missing schedules unknown',()=>{
  const dates=['2026-12-30','2026-12-31','2027-01-01'];
  const original={id:'museum',longEvent:true,dates,date:dates[0]};
  const visit={start:'2026-12-30T08:00:00Z',end:'2026-12-30T15:00:00Z',kind:'event'};
  const saved=new Set([occurrences([original],[],null,dates[0])[0].id]);
  const rows=occurrences([{...original,openingHours:{[dates[0]]:visit,[dates[1]]:null}}],[saved],null,dates[0]);
  assert.equal(rows.length,2);
  assert.ok(saved.has(rows[0].id));
  assert.equal(rows[0].end,visit.end);
  assert.equal(rows[0].multiDay,false);
  assert.equal(rows[1].multiDay,true);
});
