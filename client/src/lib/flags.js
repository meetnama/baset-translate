export const FLAG_ISO = new Set(
  'ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw xk'.split(' ')
);

export const LANG_FLAG = {
  af: 'za', am: 'et', ar: 'sa', az: 'az', be: 'by', bg: 'bg', bn: 'bd', bs: 'ba',
  ca: 'es', cs: 'cz', cy: 'gb', da: 'dk', de: 'de', el: 'gr', en: 'us', es: 'es',
  et: 'ee', eu: 'es', fa: 'ir', fi: 'fi', fil: 'ph', fr: 'fr', ga: 'ie', gl: 'es',
  gu: 'in', he: 'il', hi: 'in', hr: 'hr', hu: 'hu', hy: 'am', id: 'id', is: 'is',
  it: 'it', ja: 'jp', ka: 'ge', kk: 'kz', km: 'kh', kn: 'in', ko: 'kr', ky: 'kg',
  lo: 'la', lt: 'lt', lv: 'lv', mk: 'mk', ml: 'in', mn: 'mn', mr: 'in', ms: 'my',
  mt: 'mt', my: 'mm', nb: 'no', ne: 'np', nl: 'nl', nn: 'no', no: 'no', pa: 'in',
  pl: 'pl', pt: 'pt', ro: 'ro', ru: 'ru', si: 'lk', sk: 'sk', sl: 'si', sq: 'al',
  sr: 'rs', sv: 'se', sw: 'ke', ta: 'in', te: 'in', th: 'th', tl: 'ph', tr: 'tr',
  uk: 'ua', ur: 'pk', uz: 'uz', vi: 'vn', zh: 'cn', zu: 'za',
};

export const CODE_FLAG = {
  zh_hant: 'tw',
  zh_hans: 'cn',
  zh_yue: 'hk',
  es_419: 'mx',
};

export function flagIso(code) {
  const raw = String(code || '').trim().toLowerCase().replace(/-/g, '_');
  if (!raw) return '';
  if (CODE_FLAG[raw]) return CODE_FLAG[raw];
  const parts = raw.split('_').filter(Boolean);
  if (parts.length > 1) {
    const region = parts[parts.length - 1];
    if (region.length === 2 && FLAG_ISO.has(region)) return region;
  }
  const lang = parts[0];
  if (LANG_FLAG[lang]) return LANG_FLAG[lang];
  if (lang.length === 2 && FLAG_ISO.has(lang)) return lang;
  return '';
}
