import test from 'node:test';
import assert from 'node:assert/strict';
import { occurrences, usualHours } from './occurrences.mjs';

const dates = ['2027-01-05','2027-01-06'];
const exhibition = {id:'event', dates, date:dates[0], longEvent:true, title:{fi:'Taide'}, venue:{fi:'Museo'}, city:'espoo'};

test('a saved exhibition belongs to one day and survives a rolling date window', () => {
  const [first, second] = occurrences([exhibition], [], null, dates[0]);
  assert.notEqual(first.id, second.id);
  const saved = new Set([second.id]);
  const [next] = occurrences([{...exhibition, dates:dates.slice(1)}], [saved], null, dates[1]);
  assert.ok(saved.has(next.id));
  assert.ok(!saved.has(first.id));
});

test('legacy preferences migrate once to the selected or first visible day', () => {
  for (const [selected,today,index] of [[dates[1],dates[0],1],[null,dates[0],0],[dates[0],dates[1],1]]) {
    const saved = new Set(['event']);
    const rows = occurrences([exhibition], [saved], selected, today);
    occurrences([exhibition], [saved], dates[1-index], today);
    assert.deepEqual([...saved], [rows[index].id]);
  }
});

test('duplicate exhibitions merge per day but separate timed showings stay distinct', () => {
  const other = {...exhibition,id:'duplicate'};
  const timed = {...exhibition,longEvent:false,dates:[dates[0]],start:'2027-01-05T10:00:00Z',id:'show'};
  const rows = occurrences([exhibition,other,timed,{...timed,id:'later',start:'2027-01-05T12:00:00Z'}],[],null,dates[0]);
  assert.equal(rows.length,4);
  assert.equal(rows.filter(row=>row.multiDay).length,2);
});

test('only unambiguous weekday hours qualify as estimates', () => {
  const hours = (fi,date=dates[0])=>usualHours({description:{fi},date});
  assert.equal(hours('Ma-ti & pe klo 10-18 Ke-to klo 10-19'),'10:00–18:00');
  assert.equal(hours('Ke, la & su 12.00-17.00'),'');
  assert.equal(hours('Ke, la & su 12.00-17.00',dates[1]),'12:00–17:00');
  assert.equal(hours('Ti 10–12, ti 13–17'),'');
  assert.equal(hours('Klo 10-15'),'');
});

test('same-day duplicate publications share one card and retain the saved copy', () => {
  const first = {...exhibition, longEvent:false, dates:[dates[0]], start:'2027-01-05T10:00:00Z',
    end:'2027-01-05T11:00:00Z', address:{fi:'Ahertajantie 5'}, description:{fi:'Perheiden työpaja'}};
  const second = {...first, id:'other', venue:{fi:'WeeGee'}, address:{fi:' AHERTAJANTIE  5 '},
    start:'2027-01-05T12:00:00+02:00'};
  const saved = new Set([JSON.stringify([second.id, first.date])]);
  const rows = occurrences([first,second,first], [saved], null, first.date);
  assert.equal(rows.length,1);
  assert.deepEqual([...saved],[rows[0].id]);
  for (const change of [{address:{fi:'Katu 2'}}, {description:{fi:'Toinen työpaja'}},
    {end:'2027-01-05T12:00:00Z'}, {title:{fi:'Musiikki'}}]) {
    assert.equal(occurrences([first,{...second,...change}], [], null, first.date).length,2);
  }
});

test('a dated exhibition and a separately published identical session appear once', () => {
  const visit = {start:'2027-01-05T10:00:00Z',end:'2027-01-05T11:00:00Z'};
  const range = {...exhibition,openingHours:{[dates[0]]:visit}};
  const single = {...exhibition,...visit,id:'daily',longEvent:false,dates:[dates[0]]};
  assert.deepEqual(occurrences([range,single], [], null, dates[0]).map(x=>x.date), dates);
});

import { groupSessions, selectSessions } from './occurrences.mjs';

test('same-day shows share one card and each session retains its time and calendar id',()=>{
  const show={...exhibition,longEvent:false,dates:[dates[0]],start:'2027-01-05T08:00:00Z',id:'a'};
  const later={...show,start:'2027-01-05T13:00:00Z',id:'b',image:{url:'https://example.org/poster'}};
  const tomorrow={...show,date:dates[1],dates:[dates[1]],start:'2027-01-06T08:00:00Z',id:'c'};
  const rows=occurrences([later,show,tomorrow],[],null,dates[0]);
  const saved=new Set([rows[0].id]);
  const groups=groupSessions(rows,[saved]);
  assert.equal(groups.length,2);
  assert.deepEqual(groups[0].sessions.map(x=>x.sourceId),['a','b']);
  assert.ok(saved.has(groups[0].id));
  assert.equal(groups[0].image.url,later.image.url);
  const filtered=selectSessions(groups[0],x=>x.start===later.start);
  assert.equal(filtered.start,later.start);
  assert.equal(filtered.sessions[0].id,rows[0].id);
  assert.equal(filtered.id,groups[0].id);
  assert.notEqual(filtered.sessions[0].id,filtered.id);
  assert.equal(selectSessions(groups[0],()=>false),null);
  for(const change of [{venue:{fi:'Other'}},{ages:{min:12}},{registrationUrl:'https://example.org/signup'}]) {
    assert.equal(groupSessions([rows[0],{...rows[1],...change}]).length,2);
  }
});

test('same museum and street with postal suffix retain the official photo',()=>{
  const first={...exhibition,address:{fi:'Katu 1'}};
  const second={...first,id:'other',address:{fi:'Katu 1, 00100 Helsinki'},image:{url:'https://example.org/photo'}};
  const rows=occurrences([first,second],[],null,dates[0]);
  assert.equal(rows.length,2);
  assert.ok(rows.every(x=>x.image===second.image));
});

test('Heureka cards from older snapshots have a copyable venue address',()=>{
  const show={...exhibition,source:'Heureka',city:'vantaa',venue:{fi:'Heureka'},address:{}};
  const [row]=occurrences([show],[],null,dates[0]);
  assert.equal(row.address.fi,'Tiedepuisto 1, 01300 Vantaa');
  const [updated]=occurrences([{...show,address:{fi:'Published address'}}],[],null,dates[0]);
  assert.equal(updated.address.fi,'Published address');
});
