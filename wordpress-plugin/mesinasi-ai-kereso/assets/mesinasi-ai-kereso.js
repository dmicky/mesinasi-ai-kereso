/*!
 * Mesi Nasi – AI receptkereső widget  v1.0
 * mesinasi.hu  |  arculathű, lokális index + opcionális AI fallback
 *
 * Működés:
 *  1) A widget csak akkor tölt le bármit, amikor a látogató MEGNYITJA  -> 0 költség a nem használóknál
 *  2) Lokális index a WordPress REST API-ból (same-origin), localStorage cache 24h -> 0 API költség
 *  3) Ha a lokális keresés nem talál jót, ÉS be van állítva AI_WEBHOOK -> n8n/Claude válasz
 *  4) Minden kérdés naplózva (találat / nincs találat) a LOG_WEBHOOK-ra
 */
(function () {
  'use strict';
  if (window.__mesiNasiAI) return; window.__mesiNasiAI = true;

  /* ====================== BEÁLLÍTÁSOK ====================== */
  var CFG = {
    // n8n webhookok. Ha üresen hagyod, a widget attól is MŰKÖDIK (csak lokális keresés, AI nélkül).
    AI_WEBHOOK:  'https://n8n.connectsoft.hu/webhook/mesinasi-ai',
    LOG_WEBHOOK: 'https://n8n.connectsoft.hu/webhook/mesinasi-log',

    CONTACT_URL: 'https://mesinasi.hu/kapcsolat/',
    RECIPES_URL: 'https://mesinasi.hu/receptek/',

    // A WordPress beállítási oldalán szerkeszthető szövegek
    GREETING: 'Szia! Én a Mesi Nasi receptkeresője vagyok. Írd le, mit keresel – alapanyagot, alkalmat vagy hangulatot is – és megmutatom, hol találod.',
    CHIPS: ['Karácsonyi sütemények', 'Gluténmentes süti', 'Maradék krumplipüréből', 'Gyors vacsora'],
    PLACEHOLDER: 'pl. almás süti, gyors vacsora',

    MAX_TURNS: 5,          // ennyi kérdés után lezárja a beszélgetést (ez kereső, nem csevegő)
    RESULTS: 3,            // hány receptet ajánl egy válaszban
    CACHE_HOURS: 24,
    GOOD_SCORE: 4.0,       // e fölött biztos találat
    MIN_SCORE: 2.0,        // ez alatt "nincs jó találat" -> AI fallback + naplózás
    AI_TIMEOUT: 25000
  };

  // A WordPress bovitmeny beallitasai felulirjak a fenti ertekeket (window.MESINASI_AI_CFG).
  // Ures webhook URL = az adott reteg kikapcsolva.
  if (window.MESINASI_AI_CFG && typeof window.MESINASI_AI_CFG === 'object') {
    for (var k in window.MESINASI_AI_CFG) {
      if (Object.prototype.hasOwnProperty.call(window.MESINASI_AI_CFG, k)) {
        CFG[k] = window.MESINASI_AI_CFG[k];
      }
    }
  }

  var CAT = {
    1:   'Édes sütemények', 199: 'Egészség – Sport', 124: 'Egyszerű ételek',
    9:   'Gluténmentes',    151: 'Hírek – Magazin',  8:   'Sós sütemények',
    78:  'Torták'
  };

  // Kategória-szándék: ha a kérdés ezeket tartalmazza, előnyben részesíti az adott kategóriát
  var CAT_HINT = [
    [9,   ['glutenmentes', 'gluten', 'colias', 'coeliakia', 'lisztmentes']],
    [78,  ['torta', 'tortak', 'tortarecept', 'emeletes']],
    [8,   ['sos', 'sajtos', 'pogacsa', 'stangli', 'sosuti']],
    [1,   ['suti', 'sutemeny', 'desszert', 'edes', 'keksz', 'piskota', 'kremes']],
    [199, ['dieta', 'dietas', 'egeszseges', 'fogyokura', 'kaloria', 'edzes', 'protein', 'feherje']],
    [124, ['ebed', 'vacsora', 'foetel', 'egyszeru', 'gyors', 'husmentes', 'leves', 'koret']]
  ];

  // Magyar szinonimák / köznyelvi változatok -> keresési kulcsszó
  var SYN = {
    krumpli: 'burgonya', burgonya: 'krumpli', suti: 'sutemeny', sutemeny: 'suti',
    pite: 'retes', nudli: 'gomboc', pogacsa: 'pogacsa', tejfol: 'tejfol',
    csoki: 'csokolade', csokolade: 'csoki', kakao: 'csoki', turo: 'turos',
    alma: 'almas', meggy: 'meggyes', mak: 'makos', dio: 'dios', kokusz: 'kokuszos',
    karacsony: 'karacsonyi', husvet: 'husveti', szilveszter: 'szilveszteri',
    bejgli: 'beigli', beigli: 'bejgli', mezeskalacs: 'mezes',
    sutesnelkuli: 'sutes nelkuli', vega: 'husmentes', vegetarianus: 'husmentes',
    vegan: 'husmentes', novenyi: 'husmentes', maradek: 'maradek',
    tyuk: 'csirke', csirke: 'csirke', serteshus: 'sertes', hal: 'hal', lazac: 'lazac'
  };

  /* ====================== SEGÉDEK ====================== */
  function fold(s) {
    return (s || '').toString().toLowerCase()
      .replace(/[áà]/g, 'a').replace(/[éè]/g, 'e').replace(/[íì]/g, 'i')
      .replace(/[óò]/g, 'o').replace(/[öő]/g, 'o').replace(/[úù]/g, 'u')
      .replace(/[üű]/g, 'u').replace(/[^a-z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  // Kötőszavak, kérdőszavak és konyhai igealakok -> nem hordoznak keresési jelentést
  var STOP = {};
  ('a az egy es vagy hogy mit mi hol van volna lehet lehetne tudsz tudnal kerek kerem '
 + 'szeretnek keresek keres jo jobb ami amit amibol de is nem milyen melyik mikor miert '
 + 'recept receptet recepteket receptje receptek valami valamit kene kell kellene hogyan '
 + 'csinalni csinaljak keszitsek keszites keszitni otlet otletet otletek ajanlj ajanlasz '
 + 'mutass mutasd adj adjal nezz legyen lesz van_e sutsek sussek sutni sutok sutok_e '
 + 'fozzek fozni fozok egyek enni eszek tegyek teszek kezdjek hoz hez hoz_e ra re rol '
 + 'bol bol_e val vel nak nek tol ig ban ben ba be utan elott nelkul kozul kozott').split(' ')
    .forEach(function (w) { STOP[w] = 1; });

  // Magyar toldalékok lehántása a töre (az ékezetek már le vannak szedve)
  var SUF = ['aibol','eibol','jaibol','aiban','jaival','akbol','ekbol','okbol','oknak',
    'eknek','aknak','ainak','einak','bol','rol','tol','hoz','hez','hoz','nak','nek','val',
    'vel','ban','ben','ra','re','ba','be','on','en','ot','at','et','ok','ek','ak','ik','al',
    'el','ig','ja','je','om','em','ad','ed','ja','unk','tek','nek','os','as','es','t','k'];
  function stem(w) {
    if (w.length < 5) return w;
    for (var i = 0; i < SUF.length; i++) {
      var sf = SUF[i];
      if (w.length - sf.length >= 4 && w.slice(-sf.length) === sf) return w.slice(0, -sf.length);
    }
    return w;
  }

  function tokens(s) {
    var out = [], raw = fold(s).split(' ');
    for (var i = 0; i < raw.length; i++) {
      var t = raw[i];
      if (t.length < 3 || STOP[t]) continue;
      if (STOP[stem(t)]) continue;
      if (out.indexOf(t) === -1) out.push(t);
    }
    return out;
  }

  // Szóhasonlóság: közös előtag + tőegyezés, hogy a ragozás ne vezessen félre
  // ("almabol" ~ "almas", "lazacot" ~ "lazac", "sutok" ~ "sutese")
  function kin(a, b) {
    if (a === b) return 1;
    var sa = stem(a), sb = stem(b);
    if (sa === sb) return 0.95;
    if (a.length < 3 || b.length < 3) return 0;
    var n = Math.min(a.length, b.length), i = 0;
    while (i < n && a.charAt(i) === b.charAt(i)) i++;
    if (i >= n) return 0.9;        // az egyik a másik előtagja
    if (i >= 5) return 0.8;
    if (i >= 4) return 0.62;
    if (i >= 3 && Math.min(sa.length, sb.length) >= 3) return 0.4;
    return 0;
  }

  function esc(s) {
    return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function beacon(url, data) {
    if (!url) return;
    try {
      var body = JSON.stringify(data);
      // text/plain: így "simple request" lesz, nem kell CORS preflight -> a beacon nem akad el
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([body], { type: 'text/plain;charset=UTF-8' }));
      } else {
        fetch(url, { method: 'POST', body: body, keepalive: true, mode: 'cors',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }).catch(function(){});
      }
    } catch (e) {}
  }

  /* ====================== INDEX ====================== */
  var IDX = null, loading = null;
  var CACHE_KEY = 'mesinasi_idx_v1';

  function decodeEnt(s) {
    var d = document.createElement('textarea'); d.innerHTML = s || '';
    return d.value.replace(/\s+/g, ' ').trim();
  }

  function loadIndex() {
    if (IDX) return Promise.resolve(IDX);
    if (loading) return loading;

    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (c && c.t && (Date.now() - c.t) < CFG.CACHE_HOURS * 36e5 && c.d && c.d.length) {
        IDX = c.d; return Promise.resolve(IDX);
      }
    } catch (e) {}

    loading = (function () {
      var all = [], page = 1;
      function next() {
        return fetch('/wp-json/wp/v2/posts?per_page=100&page=' + page +
                     '&orderby=date&order=desc&_fields=link,title,categories,tags', { credentials: 'omit' })
          .then(function (r) { if (!r.ok) throw new Error('rest'); return r.json(); })
          .then(function (rows) {
            rows.forEach(function (p) {
              var title = decodeEnt(p.title && p.title.rendered);
              if (!title) return;
              all.push({ t: title, u: p.link, c: p.categories || [], g: p.tags || [], f: fold(title) });
            });
            if (rows.length === 100 && page < 6) { page++; return next(); }
            return all;
          });
      }
      return next().then(function (d) {
        IDX = d;
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (e) {}
        return d;
      }).catch(function () { IDX = []; return IDX; });
    })();
    return loading;
  }

  /* ====================== KERESÉS ====================== */
  function search(q) {
    var qt = tokens(q); if (!qt.length || !IDX) return [];
    var hintCats = [];
    var fq = fold(q);
    CAT_HINT.forEach(function (h) {
      for (var i = 0; i < h[1].length; i++) {
        if (fq.indexOf(h[1][i]) !== -1) { hintCats.push(h[0]); break; }
      }
    });

    var scored = [];
    for (var i = 0; i < IDX.length; i++) {
      var p = IDX[i], tt = p.f.split(' '), s = 0, matched = 0, strongest = 0;
      for (var a = 0; a < qt.length; a++) {
        var best = 0, syn = SYN[qt[a]] ? fold(SYN[qt[a]]) : null;
        for (var b = 0; b < tt.length; b++) {
          var k = kin(qt[a], tt[b]);
          if (syn) { var k2 = kin(syn, tt[b]) * 0.95; if (k2 > k) k = k2; }
          if (k > best) best = k;
          if (best === 1) break;
        }
        if (best === 0 && p.f.indexOf(qt[a]) !== -1) best = 0.6;
        if (best > strongest) strongest = best;
        if (best > 0) { matched++; s += best * 2; }
      }
      if (!matched || strongest < 0.75) continue;  // kell legalább egy érdemi szóegyezés
      if (matched === qt.length && qt.length > 1) s += 2;        // minden kulcsszó megvan
      if (p.f.indexOf(fq) !== -1) s += 3;                         // teljes kifejezés a címben
      for (var h = 0; h < hintCats.length; h++) {
        if (p.c.indexOf(hintCats[h]) !== -1) s += 1.5;            // kategória-szándék
      }
      s += Math.max(0, (1 - i / IDX.length)) * 0.4;               // frissebb kicsit előre
      scored.push({ p: p, s: s, all: matched === qt.length });
    }
    scored.sort(function (x, y) { return y.s - x.s; });
    return scored;
  }

  /* ====================== UI ====================== */
  var CSS = ''
  + '#mnai,#mnai-btn{font-family:Poppins,system-ui,sans-serif;box-sizing:border-box}'
  + '#mnai *,#mnai *::before,#mnai *::after{box-sizing:border-box}'
  + '#mnai-btn{position:fixed;right:18px;bottom:var(--mnai-b,18px);z-index:99998;display:flex;align-items:center;gap:9px;'
  + 'background:#EA5153;color:#fff;border:0;border-radius:999px;padding:13px 19px;cursor:pointer;'
  + 'font-size:15px;font-weight:600;box-shadow:0 8px 26px rgba(62,48,35,.28);transition:transform .18s,box-shadow .18s}'
  + '#mnai-btn:hover{transform:translateY(-2px);box-shadow:0 12px 32px rgba(62,48,35,.34)}'
  + '#mnai-btn svg{width:19px;height:19px;flex:0 0 auto}'
  + '#mnai{position:fixed;right:18px;bottom:var(--mnai-b,18px);z-index:99999;width:350px;max-width:calc(100vw - 24px);'
  + 'height:470px;max-height:calc(100vh - var(--mnai-b,18px) - 20px);background:#FFFBF8;border:1px solid #EFE4D8;border-radius:20px;'
  + 'box-shadow:0 18px 60px rgba(62,48,35,.26);display:none;flex-direction:column;overflow:hidden}'
  + '#mnai.on{display:flex}'
  + '#mnai header{background:#3E3023;color:#FFFBF8;padding:15px 16px;display:flex;align-items:center;gap:11px;flex:0 0 auto}'
  + '#mnai header .ttl{font-family:"Playfair Display",Georgia,serif;font-size:19px;line-height:1.15;margin:0;font-weight:700}'
  + '#mnai header .sub{font-size:11.5px;opacity:.72;margin-top:2px;letter-spacing:.2px}'
  + '#mnai header .ic{width:34px;height:34px;border-radius:50%;background:#EA5153;display:flex;align-items:center;'
  + 'justify-content:center;flex:0 0 auto}'
  + '#mnai header .ic svg{width:18px;height:18px}'
  + '#mnai .x{margin-left:auto;background:transparent;border:0;color:#FFFBF8;opacity:.75;cursor:pointer;'
  + 'font-size:24px;line-height:1;padding:2px 5px;border-radius:7px}'
  + '#mnai .x:hover{opacity:1;background:rgba(255,255,255,.12)}'
  + '#mnai .log{flex:1 1 auto;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:12px;'
  + 'scrollbar-width:thin;scrollbar-color:#DCCDBE transparent}'
  + '#mnai .log::-webkit-scrollbar{width:7px}'
  + '#mnai .log::-webkit-scrollbar-thumb{background:#DCCDBE;border-radius:9px}'
  + '#mnai .b{max-width:92%;padding:11px 14px;border-radius:15px;font-size:14.5px;line-height:1.55;color:#3E3023;'
  + 'animation:mnin .22s ease-out}'
  + '@keyframes mnin{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}'
  + '@media (prefers-reduced-motion:reduce){#mnai .b{animation:none}#mnai-btn{transition:none}}'
  + '#mnai .bot{background:#F9F5EF;border:1px solid #EFE4D8;border-bottom-left-radius:5px;align-self:flex-start}'
  + '#mnai .me{background:#EA5153;color:#fff;border-bottom-right-radius:5px;align-self:flex-end}'
  + '#mnai .hit{display:flex;gap:11px;align-items:flex-start;text-decoration:none;background:#fff;'
  + 'border:1px solid #EFE4D8;border-radius:13px;padding:11px 12px;transition:border-color .15s,transform .15s}'
  + '#mnai .hit:hover{border-color:#EA5153;transform:translateX(2px)}'
  + '#mnai .hit .n{flex:0 0 auto;width:23px;height:23px;border-radius:50%;background:#C1A468;color:#fff;'
  + 'font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;margin-top:1px}'
  + '#mnai .hit .tt{font-size:14px;font-weight:600;color:#3E3023;line-height:1.35;display:block}'
  + '#mnai .hit .cc{font-size:11px;color:#9A8268;margin-top:3px;display:block;letter-spacing:.2px}'
  + '#mnai .hits{display:flex;flex-direction:column;gap:7px;align-self:stretch;max-width:100%}'
  + '#mnai .chips{display:flex;flex-wrap:wrap;gap:6px;align-self:flex-start;max-width:100%}'
  + '#mnai .chip{background:#fff;border:1px solid #DCCDBE;color:#6B5B4A;border-radius:999px;padding:7px 12px;'
  + 'font-size:12.5px;cursor:pointer;font-family:inherit;transition:all .15s}'
  + '#mnai .chip:hover{border-color:#EA5153;color:#EA5153}'
  + '#mnai .cta{display:inline-block;background:#9EAD80;color:#fff;text-decoration:none;border-radius:10px;'
  + 'padding:9px 15px;font-size:13.5px;font-weight:600;margin-top:4px}'
  + '#mnai .cta:hover{background:#8b9a6e}'
  + '#mnai .dots span{display:inline-block;width:6px;height:6px;border-radius:50%;background:#C1A468;margin-right:4px;'
  + 'animation:mnb 1s infinite}'
  + '#mnai .dots span:nth-child(2){animation-delay:.15s}#mnai .dots span:nth-child(3){animation-delay:.3s}'
  + '@keyframes mnb{0%,60%,100%{opacity:.3}30%{opacity:1}}'
  + '#mnai form{flex:0 0 auto;border-top:1px solid #EFE4D8;background:#fff;padding:11px;display:flex;gap:8px}'
  + '#mnai input{flex:1 1 auto;border:1px solid #DCCDBE;border-radius:11px;padding:11px 13px;font-size:15px;'
  + 'font-family:inherit;color:#3E3023;background:#FFFCFA;min-width:0}'
  + '#mnai input:focus{outline:2px solid #EA5153;outline-offset:-1px;border-color:#EA5153}'
  + '#mnai button.go{flex:0 0 auto;background:#EA5153;border:0;border-radius:11px;width:44px;cursor:pointer;'
  + 'display:flex;align-items:center;justify-content:center}'
  + '#mnai button.go:disabled{opacity:.45;cursor:not-allowed}'
  + '#mnai button.go svg{width:19px;height:19px}'
  + '#mnai .fine{font-size:10.5px;color:#9A8268;text-align:center;padding:0 11px 9px;background:#fff;flex:0 0 auto}'
  + '#mnai .fine a{color:#9A8268}'
  /* --- védelem a téma (Elementor/Hello) globális stílusai ellen --- */
  + '#mnai input[type=text]{all:unset;box-sizing:border-box!important;flex:1 1 auto!important;min-width:0!important;'
  + 'width:auto!important;max-width:none!important;height:auto!important;margin:0!important;'
  + 'border:1px solid #DCCDBE!important;border-radius:11px!important;padding:11px 13px!important;'
  + 'font:400 15px/1.4 Poppins,system-ui,sans-serif!important;color:#3E3023!important;background:#FFFCFA!important;'
  + 'text-align:left!important;text-indent:0!important;box-shadow:none!important;cursor:text}'
  + '#mnai input[type=text]:focus{outline:2px solid #EA5153!important;outline-offset:-1px!important;border-color:#EA5153!important}'
  + '#mnai input[type=text]::placeholder{color:#9A8268!important;opacity:1!important;font-size:14px!important}'
  + '#mnai .fine,#mnai .fine a{font:400 10.5px/1.5 Poppins,system-ui,sans-serif!important;color:#9A8268!important}'
  + '#mnai .fine a{text-decoration:underline!important;display:inline!important}'
  + '#mnai a.hit{text-decoration:none!important;font-size:14px!important}'
  + '#mnai a.cta{color:#fff!important;text-decoration:none!important;font:600 13.5px/1.4 Poppins,system-ui,sans-serif!important}'
  + '#mnai button{min-height:0!important;text-transform:none!important;letter-spacing:normal!important;box-shadow:none}'
  + '#mnai button.go{padding:0!important;height:auto!important;align-self:stretch;background:#EA5153!important;border:0!important;border-radius:11px!important}'
  + '#mnai button.chip{background:#fff!important;color:#6B5B4A!important;border:1px solid #DCCDBE!important;'
  + 'border-radius:999px!important;padding:7px 12px!important;font:400 12.5px/1.3 Poppins,system-ui,sans-serif!important}'
  + '#mnai button.chip:hover{border-color:#EA5153!important;color:#EA5153!important}'
  + '#mnai .x{background:transparent!important;color:#FFFBF8!important;border:0!important;padding:2px 5px!important;font-size:24px!important}'
  + '#mnai p.ttl{margin:0!important;color:#FFFBF8!important}'
  + '#mnai-btn{background:#EA5153!important;color:#fff!important;border:0!important;border-radius:999px!important;'
  + 'padding:13px 19px!important;font:600 15px/1.2 Poppins,system-ui,sans-serif!important;text-transform:none!important}'
  + '@media (max-width:520px){#mnai{right:0;left:0;bottom:var(--mnai-pb,0px);width:auto;max-width:none;'
  + 'height:calc(100vh - var(--mnai-pb,0px) - 56px);height:calc(100dvh - var(--mnai-pb,0px) - 56px);'
  + 'max-height:none;border-radius:18px 18px 0 0;border-left:0;border-right:0;border-bottom:0}'
  + '#mnai-btn{right:12px!important;padding:11px 15px!important;font-size:14px!important}}';

  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">'
    + '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
  var SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" '
    + 'stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';

  var panel, logEl, input, goBtn, turns = 0, closed = false;
  var SID = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function scroll() { logEl.scrollTop = logEl.scrollHeight; }

  function bot(html) { var b = el('div', 'b bot', html); logEl.appendChild(b); scroll(); return b; }
  function me(text) { logEl.appendChild(el('div', 'b me', esc(text))); scroll(); }

  function hits(list) {
    var w = el('div', 'hits'), h = '';
    list.forEach(function (r, i) {
      var cats = (r.p.c || []).map(function (c) { return CAT[c]; })
        .filter(function (x) { return x && x !== 'Hírek – Magazin'; });
      h += '<a class="hit" href="' + esc(r.p.u) + '" data-mn="hit">'
        + '<span class="n">' + (i + 1) + '</span><span><span class="tt">' + esc(r.p.t) + '</span>'
        + (cats.length ? '<span class="cc">' + esc(cats.join(' · ')) + '</span>' : '') + '</span></a>';
    });
    w.innerHTML = h; logEl.appendChild(w); scroll();
  }

  function chips(arr) {
    var w = el('div', 'chips');
    arr.forEach(function (t) {
      var b = el('button', 'chip', esc(t));
      b.type = 'button';
      b.addEventListener('click', function () { ask(t); });
      w.appendChild(b);
    });
    logEl.appendChild(w); scroll();
  }

  function contactCTA(msg) {
    bot(msg + '<br><a class="cta" href="' + CFG.CONTACT_URL + '">Kérdezem Mesit &rarr;</a>');
  }

  function finish() {
    closed = true;
    input.disabled = true; goBtn.disabled = true;
    input.placeholder = 'A kereső lezárult';
    contactCTA('Ennyit tudok egy körben segíteni &ndash; így marad gyors. '
      + 'Ha bővebb infó kell, írj Mesinek, ő személyesen válaszol:');
  }

  /* ---------- AI fallback ---------- */
  function aiAsk(q, weak) {
    if (!CFG.AI_WEBHOOK) return Promise.resolve(null);
    var ctrl = new AbortController();
    var to = setTimeout(function () { ctrl.abort(); }, CFG.AI_TIMEOUT);
    return fetch(CFG.AI_WEBHOOK, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: q, sid: SID, turn: turns,
        candidates: weak.slice(0, 12).map(function (r) { return { t: r.p.t, u: r.p.u }; })
      })
    }).then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (j) { clearTimeout(to); return j; });
  }

  /* ---------- fő kérdéskezelő ---------- */
  /* Két szint:
   *  A) biztos lokális találat (score >= GOOD_SCORE)  -> azonnali válasz, 0 API-költség
   *  B) bizonytalan vagy nincs találat               -> n8n/Claude a lokális jelöltekkel
   * Mivel a kérdések nagy része az A ágon megy el, az AI csak a maradékra fut.
   */
  function ask(q) {
    q = (q || '').trim();
    if (!q || closed) return;
    me(q); input.value = ''; turns++;
    goBtn.disabled = true;

    var think = bot('<span class="dots"><span></span><span></span><span></span></span>');
    var done = function () {
      goBtn.disabled = closed;
      if (turns >= CFG.MAX_TURNS) finish(); else input.focus();
    };

    loadIndex().then(function () {
      var res = search(q);
      var usable = res.filter(function (r) { return r.s >= CFG.MIN_SCORE; });
      // Egyedül csak akkor válaszol a beépített kereső, ha a keresés rövid, kulcsszavas,
      // és MINDEN érdemi szava megvan a legjobb találat címében. Mondatszerű kérdés,
      // vagy bármilyen ki nem elégített szó -> az AI dönt a teljes tartalomlista alapján.
      var words = q.split(/\s+/).length;
      var sure = usable.length && usable[0].s >= CFG.GOOD_SCORE && usable[0].all
        && words <= 4 && q.indexOf('?') === -1;

      // --- A) biztos találat: lokálisan, ingyen ---
      if (sure) {
        think.remove();
        var top = usable.slice(0, CFG.RESULTS);
        bot(top.length === 1 ? 'Ezt találtam rá:'
                             : 'Ezeket találtam &ndash; kattints, és megnyitom a receptet:');
        hits(top);
        beacon(CFG.LOG_WEBHOOK, { sid: SID, q: q, hits: usable.length, status: 'hit',
          score: Math.round(usable[0].s * 10) / 10, top: top[0].p.t,
          url: location.pathname, ts: new Date().toISOString() });
        if (usable.length > CFG.RESULTS) {
          bot('Van még ' + (usable.length - CFG.RESULTS) + ' hasonló. Pontosítsd, ha nem ez kell &ndash; '
            + 'pl. „gluténmentes", „sütés nélkül", „gyors".');
        }
        return done();
      }

      // --- B) bizonytalan vagy semmi: AI a lokális jelöltekkel ---
      return aiAsk(q, res).then(function (j) {
        think.remove();

        if (j && (j.answer || (j.links && j.links.length))) {
          if (j.answer) bot(esc(j.answer));
          if (j.links && j.links.length) {
            hits(j.links.slice(0, CFG.RESULTS).map(function (l) {
              return { p: { t: l.title || l.t, u: l.url || l.u, c: l.cats || [] } };
            }));
          }
          beacon(CFG.LOG_WEBHOOK, { sid: SID, q: q, hits: usable.length, status: 'ai',
            score: usable.length ? Math.round(usable[0].s * 10) / 10 : 0,
            url: location.pathname, ts: new Date().toISOString() });
          return done();
        }

        // AI nem elérhető / nem tudott segíteni -> a legközelebbi lokális találatok, majd kapcsolat
        if (usable.length) {
          bot('Pontos egyezés nincs, de ezek állnak hozzá a legközelebb:');
          hits(usable.slice(0, CFG.RESULTS));
          contactCTA('Ha egyik sem az, amit kerestél, írd meg Mesinek &ndash; '
            + 'feljegyzem a kérdést, és ebből születnek az új receptek:');
          beacon(CFG.LOG_WEBHOOK, { sid: SID, q: q, hits: usable.length, status: 'weak',
            score: Math.round(usable[0].s * 10) / 10, top: usable[0].p.t,
            url: location.pathname, ts: new Date().toISOString() });
        } else {
          contactCTA('Erre most nem találtam receptet az oldalon. Feljegyeztem a kérdésed, '
            + 'hogy Mesi megírhassa &ndash; ha sürgős, kérdezd meg tőle közvetlenül:');
          chips(['Karácsonyi sütemények', 'Gluténmentes', 'Gyors desszert', 'Sós sütemények']);
          beacon(CFG.LOG_WEBHOOK, { sid: SID, q: q, hits: 0, status: 'miss',
            url: location.pathname, ts: new Date().toISOString() });
        }
        return done();
      });
    }).catch(function () {
      think.remove();
      contactCTA('Valami elromlott a keresésben. Addig a receptek itt böngészhetők: '
        + '<a href="' + CFG.RECIPES_URL + '">összes recept</a>. Vagy írj Mesinek:');
      done();
    });
  }

  /* ---------- igazodás az alsó (anchor) hirdetéshez ----------
   * A widget soha nem takarhatja ki a rögzített alsó hirdetéssávot:
   * megmérjük a magasságát, és a gombot + panelt fölé toljuk.
   * A hirdetéshez magához nem nyúlunk, csak a saját pozíciónkat állítjuk. */
  function adOffset() {
    var vh = window.innerHeight, max = 0, els;
    try {
      els = document.querySelectorAll('ins.adsbygoogle, [id^="google_ads_iframe"], [id*="anchor"]');
      for (var i = 0; i < els.length; i++) {
        var e = els[i], cs = window.getComputedStyle(e);
        if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
        var r = e.getBoundingClientRect();
        if (r.height < 20 || r.height > vh * 0.4) continue;       // nem sáv, vagy teljes képernyős
        if (r.bottom < vh - 6 || r.top < vh * 0.5) continue;      // nem az alján van
        max = Math.max(max, vh - r.top);
      }
    } catch (err) {}
    return Math.round(max);
  }
  var lastOff = -1;
  function place() {
    var o = adOffset();
    if (o === lastOff) return;
    lastOff = o;
    var st = document.documentElement.style;
    st.setProperty('--mnai-b', (o ? o + 12 : 18) + 'px');   // asztali: gomb + panel alja
    st.setProperty('--mnai-pb', (o ? o + 4 : 0) + 'px');    // mobil: panel alja
  }

  /* ---------- felépítés ---------- */
  function build() {
    var st = el('style'); st.textContent = CSS; document.head.appendChild(st);

    var btn = el('button', null, ICON + '<span>Receptkereső</span>');
    btn.id = 'mnai-btn'; btn.type = 'button';
    btn.setAttribute('aria-label', 'AI receptkereső megnyitása');
    document.body.appendChild(btn);

    panel = el('div');
    panel.id = 'mnai';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-label', 'Mesi Nasi AI receptkereső');
    panel.innerHTML =
      '<header><span class="ic">' + ICON + '</span><div><p class="ttl">Receptkereső</p>'
      + '<div class="sub">Mondd el, mit keresel &ndash; megtalálom</div></div>'
      + '<button class="x" type="button" aria-label="Bezárás">&times;</button></header>'
      + '<div class="log" role="log" aria-live="polite"></div>'
      + '<form autocomplete="off"><input type="text" placeholder="' + esc(String(CFG.PLACEHOLDER || '')) + '" '
      + 'aria-label="Keresés" maxlength="140"><button class="go" type="submit" aria-label="Keresés">'
      + SEND + '</button></form>'
      + '<div class="fine">380 recept közt keresek az oldalon. Bővebb kérdés: '
      + '<a href="' + CFG.CONTACT_URL + '">kapcsolati űrlap</a></div>';
    document.body.appendChild(panel);

    logEl = panel.querySelector('.log');
    input = panel.querySelector('input');
    goBtn = panel.querySelector('.go');

    var opened = false;
    function open() {
      place();
      panel.classList.add('on');
      btn.style.display = 'none';
      if (!opened) {
        opened = true;
        loadIndex();
        bot(esc(String(CFG.GREETING || '')).replace(/\n/g, '<br>'));
        if (CFG.CHIPS && CFG.CHIPS.length) chips(CFG.CHIPS.slice(0, 6));
      }
      setTimeout(function () { input.focus(); }, 60);
    }
    function close() { panel.classList.remove('on'); btn.style.display = ''; btn.focus(); }

    btn.addEventListener('click', open);
    panel.querySelector('.x').addEventListener('click', close);
    panel.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault(); ask(input.value);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && panel.classList.contains('on')) close();
    });
    logEl.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('[data-mn=hit]') : null;
      if (a) beacon(CFG.LOG_WEBHOOK, { sid: SID, status: 'click', url: a.getAttribute('href'),
        ts: new Date().toISOString() });
    });

    place();
    window.addEventListener('resize', place);
    setInterval(place, 1500);   // a hirdetéssáv később is megjelenhet / összecsukható

    window.mesiNasiOpen = open;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else { build(); }
})();
