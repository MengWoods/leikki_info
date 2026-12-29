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
