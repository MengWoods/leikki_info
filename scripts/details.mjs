const types = {
  games:/lautapel|pelipäiv|shakki|chess|board game|pelikerho|gaming/,
  science:/tiede|science|roboti|koodaus|programming|heureka/,
  stage:/teatter|theat(re|er)|sirkus|circus|elokuv|cinema|kino |nukketeatt/,
  music:/musiik|music|konsert|concert|laulu|singing|muskari/,
  movement:/liikunta|jumppa|temppurata|urheilu|luistel|skating|futsal|jalkapallo|voimistelu|tanssi|dance|movement|exercise|perhepeuhu|obstacle/,
  creative:/työpaja|taidepaja|askartel|käsityö|maalaus|workshop|craft|painting/,
  quiet:/satu(tuokio|tunti)|story.?time|reading|lukutuokio|lukupiiri/,
  nature:/luonto|metsäretk|nature trail|wildlife|linturetk/,
  festival:/festiva|karneva|juhla|bileet|carnival/,
  social:/perhekahvila|family caf|vauvatreff|vauva-aamu|perheaamu|kohtaamispaikka/,
  play:/leikki|playground|play session|asukaspuisto|family play/,
  exhibition:/näyttely|museo|museum|exhibition/
};
export function details(text, title, venue) {
  const match=s=>Object.keys(types).filter(k=>types[k].test(s));
  const tags=[...new Set([...match(title.toLowerCase()),...match(text)])];
  if (!tags.length) tags.push('other');
  const inside=/sisätil|sisällä|indoors?\b/.test(text);
  const outside=/ulkona|ulkotilo|outdoors?\b|ulkokent|metsäretk/.test(text);
  const park=/leikkipuisto|asukaspuisto|playground/i.test(venue);
  const indoorVenue=/jäähalli|liikuntasali|skeittihalli|kulttuurikeskus|näyttelykeskus|nuorisotalo|palvelukeskus|sellosali|finlandia-talo|kirkko|kirjasto|bibliotek|library|museo|museum|teatter|theatre|liikuntahalli|uimahalli|urheilutalo|kulttuuritalo|^emma$|heureka|kauppakeskus|elokuvateatter/i.test(venue);
  const environment=inside && outside ? 'mixed' : outside ? 'outdoor' : inside || indoorVenue ? 'indoor' : park ? 'mixed' : 'unknown';
  const conditions={
    full:/loppuunmyyty|sold out|ryhmä on täynnä|tapahtuma on täynnä|\/ täynnä/,
    queue:/jonotuslist|varasij|waiting list/,
    guardian:/aikuisen (?:seurassa|kanssa)|huoltajan kanssa|must be accompanied/,
    libraryCard:/tarvitsee.{0,50}kirjastokort|library card required/,
    materials:/materiaalimaksu|materials fee/,
    childrenFree:/lapset ilmaiseksi|children (?:enter )?free|lapsille maksuton/,
    admission:/museon pääsylip|museum (?:ticket|admission)|pääsymaksun hinnalla/
  };
  return {tags,environment,estimatedEnvironment:!inside && !outside && (indoorVenue || park),
    conditions:Object.keys(conditions).filter(k=>conditions[k].test(text))};
}
export function parseAge(text) {
  // Ticket brackets and adult supervision rules do not limit attendance.
  text=text.replace(/(?:alle |under |yli )?\d{1,2}(?:\s*[-–]\s*\d{1,2})?\s*[- ]?(?:vuotia\w*|v\b\.?|år|years?)(?=\s*(?:lapset\s+)?(?:\d+(?:[.,]\d+)?\s*€|ilmais|maksut|free|vapaa pääsy))/gi,' ');
  const range=text.match(/\b(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*[- ]?(?:vuotia|v\b|år|year[- ]olds?|years? old)/i);
  if (range && +range[1]<=+range[2]) return [+range[1],+range[2]];
  const under=text.match(/\b(?:alle|under)\s*(\d{1,2})\s*[- ]?(?:vuotia|v\b|år|years?)(?![^.!?]{0,20}(?:free|ilmais|maksut|aikuis|accompan))/i);
  if (under) return [null,+under[1]-1];
  const min=text.match(/\b(?:yli|over|från|alkaen|vähintään)\s*(\d{1,2})\s*[- ]?(?:vuotia|v\b|år|years?)|(?:ikäraja|ikäsuositus|ages?)\s*:?\s*(\d{1,2})\s*\+/i);
  return min ? [Number(min[1] || min[2]),null] : [null,null];
}
