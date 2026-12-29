const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Helsinki' });

const normalized = value => (value || '').normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
const localText = field => normalized(field?.fi || field?.en);

function cardKeys(row) {
  const title = localText(row.title);
  const venue = localText(row.venue);
  const address = localText(row.address);
  const description = localText(row.description);
  const keys = [row.id];
  if (!title) return keys;
  // Compare the actual daily slot, not the original publication or exhibition dates.
  const slot = row.multiDay ? [] : [Date.parse(row.start), row.end ? Date.parse(row.end) : null];
  const base = [row.date, row.city, title, slot, address];
  if (venue) keys.push(JSON.stringify([...base, 'venue', venue]));
  // A museum and its host building can publish the same session under different names.
  // A shared street address alone is insufficient for simultaneous activities.
  if (address && description && description !== '-') {
    keys.push(JSON.stringify([...base, 'description', description]));
  }
  return keys;
}

// A date range describes availability, not a series of confirmed opening times.
export function occurrences(activities, preferences, preferredDate, today) {
  const result = [];
  const cards = new Map();
  for (const activity of activities) {
    const dates = (activity.dates || [activity.date]).filter(day=>activity.openingHours?.[day]!==null);
    const untimed = activity.longEvent || dates.length > 1 || !activity.start?.includes('T')
      || localDay.format(new Date(activity.start)) !== activity.date;
    const legacyDay = preferredDate >= today && dates.includes(preferredDate)
      ? preferredDate : dates.find(date => date >= today) || dates[0];
    for (const date of dates) {
      const id = JSON.stringify([activity.id, date]);
      const visit = activity.openingHours?.[date];
      const row = {...activity, date, id, sourceId:activity.id, multiDay:untimed && !visit};
      if (visit) Object.assign(row,{visit,start:visit.start,end:visit.end});
      const keys = cardKeys(row);
      const existing = keys.map(key=>cards.get(key)).find(Boolean);
      if (!existing) result.push(row);
      for (const key of keys) cards.set(key, existing || row);
      for (const set of preferences) {
        if (date === legacyDay && set.delete(activity.id)) set.add(id);
        if (existing && existing.id !== id && set.delete(id)) set.add(existing.id);
      }
    }
  }
  return result;
}

// Only show explicitly weekday-qualified hours, never the first/last timestamp of an exhibition.
export function usualHours(activity) {
  const days = ['su','ma','ti','ke','to','pe','la'];
  const day = new Date(activity.date+'T12:00Z').getUTCDay();
  const text = [activity.description?.fi, activity.practical?.fi].filter(Boolean).join(' ');
  const ranges = new Set();
  for (const match of text.matchAll(/\b((?:ma|ti|ke|to|pe|la|su)(?:\s*[-–,&]\s*(?:ma|ti|ke|to|pe|la|su))*)\s+(?:klo\s*)?(\d{1,2})(?:[.:](\d\d))?\s*[-–]\s*(\d{1,2})(?:[.:](\d\d))?(?!\d)/gi)) {
    const [,weekdays,h,m='00',end,min='00'] = match;
    if (+h >= +end || +end > 24 || +m > 59 || +min > 59) continue;
    for (const part of weekdays.toLowerCase().split(/\s*[,&]\s*/)) {
      const [a,b=a] = part.split(/\s*[-–]\s*/).map(s=>days.indexOf(s));
      if ((day-a+7)%7 <= (b-a+7)%7) ranges.add(h.padStart(2,'0')+':'+m+'–'+end.padStart(2,'0')+':'+min);
    }
  }
  return ranges.size === 1 ? [...ranges][0] : '';
}
