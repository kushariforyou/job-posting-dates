// ==UserScript==
// @name         Job Posting Dates
// @namespace    https://github.com/kushariforyou
// @version      1.18
// @description  Shows when a job was posted, edited and closes, pulled from the ATS's own data (Greenhouse, Lever, Ashby, Workday, Phenom, Eightfold, UKG/UltiPro, Quarksup, BambooHR, SmartRecruiters, Workable, iCIMS, plus any site with schema.org JobPosting data).
// @match        *://*/*
// @exclude      *://*.linkedin.com/*
// @exclude      *://linkedin.com/*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @connect      boards-api.greenhouse.io
// @connect      boards-api.eu.greenhouse.io
// @connect      api.lever.co
// @connect      api.eu.lever.co
// @connect      api.ashbyhq.com
// @connect      api.smartrecruiters.com
// @connect      api.gem.com
// @homepageURL  https://github.com/kushariforyou/job-posting-dates
// @supportURL   https://github.com/kushariforyou/job-posting-dates/issues
// @downloadURL  https://raw.githubusercontent.com/kushariforyou/job-posting-dates/main/job-post-dates.user.js
// @updateURL    https://raw.githubusercontent.com/kushariforyou/job-posting-dates/main/job-post-dates.user.js
// @license      MIT
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';
  console.info('[Job dates] v1.18 loaded on', location.href);

  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // Quarksup (candidate.quarksup.net) loads its job data with a signed request we can't repeat,
  // so we keep a copy of its job-listings responses (fetch or XHR) as the page receives them. This is why the
  // script starts at document-start; everything else waits for the page to load as before.
  const QUARKS = [];
  if (/(^|\.)quarksup\.net$/i.test(location.hostname) && typeof W.fetch === 'function') {
    const orig = W.fetch;
    W.fetch = function (input, init) {
      const p = orig.apply(this, arguments);
      try {
        const u = String((input && input.url) || input);
        if (/\/recruitment\/public\/job-listings/i.test(u)) p.then(r => r.clone().json()).then(j => QUARKS.push(j)).catch(() => {});
      } catch (e) {}
      return p;
    };
    // ...and the same for XMLHttpRequest, which the page uses on most loads.
    const XP = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
    if (XP) {
      const open = XP.open;
      XP.open = function (method, url) {
        try {
          if (/\/recruitment\/public\/job-listings/i.test(String(url))) {
            this.addEventListener('load', function () {
              try { const t = this.responseType === 'json' ? this.response : JSON.parse(this.responseText); if (t) QUARKS.push(t); } catch (e) {}
            });
          }
        } catch (e) {}
        return open.apply(this, arguments);
      };
    }
  }
  const DATE_KEY = /(date|posted|publish|created|updated|modified|expir|valid|closing|deadline|released|^start|^end)/i;
  const SKIP_KEY = /birth/i;

  // ---------- helpers ----------
  function getJSON(url, opts = {}) {
    return new Promise((resolve) => {
      const sameOrigin = (() => { try { return new URL(url, location.href).origin === location.origin; } catch (e) { return false; } })();
      if (sameOrigin || typeof GM_xmlhttpRequest === 'undefined') {
        fetch(url, { credentials: 'include', headers: { Accept: 'application/json', ...(opts.headers || {}) } })
          .then(r => (r.ok ? r.json() : null)).then(resolve).catch(() => resolve(null));
        return;
      }
      GM_xmlhttpRequest({
        method: 'GET', url, headers: { Accept: 'application/json' }, timeout: 15000,
        onload: r => { try { resolve(r.status < 400 ? JSON.parse(r.responseText) : null); } catch (e) { resolve(null); } },
        onerror: () => resolve(null), ontimeout: () => resolve(null),
      });
    });
  }

  function toDate(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number' || /^\d{12,13}$/.test(String(v))) return new Date(Number(v));          // epoch ms (Lever)
    if (/^\d{9,10}$/.test(String(v))) return new Date(Number(v) * 1000);                               // epoch s
    const s = String(v).trim();
    if (!/\d{4}|\d{1,2}[\/.-]\d{1,2}|[A-Za-z]{3,9}\.? \d{1,2}/.test(s)) return null;
    // Date-only values ("2026-08-17" or Phenom's "2026-09-30-07:00") are calendar days: keep the same day in your timezone.
    const day = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[+-]\d{2}:\d{2}|Z)?$/);
    if (day) { const d = new Date(+day[1], +day[2] - 1, +day[3]); d.dateOnly = true; return d; }
    const mid = s.match(/^(\d{4})-(\d{2})-(\d{2})T00:00:00(?:\.0+)?(?:Z|[+-]00:?00)$/);   // midnight UTC = a date, not a time
    if (mid) { const d = new Date(+mid[1], +mid[2] - 1, +mid[3]); d.dateOnly = true; return d; }
    const d = new Date(s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    if (!isNaN(d) && !/\d{1,2}:\d{2}/.test(s)) d.dateOnly = true;                                  // "Dec 4, 2026" has no time
    return isNaN(d) ? null : d;
  }

  function ago(d) {
    const ref = d.dateOnly ? new Date(new Date().toDateString()) : new Date();   // whole calendar days for date-only values
    const days = Math.round((ref - d) / 86400000);
    if (days === 0) return 'today';
    if (days < 0) return `in ${-days} day${days === -1 ? '' : 's'}`;
    if (days < 60) return `${days} day${days === 1 ? '' : 's'} ago`;
    return `${(days / 30.4).toFixed(1)} months ago`;
  }

  // Times are shown in YOUR timezone (whatever this computer is set to), with the zone written next to them.
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  const tzShort = (d = new Date()) => (new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(d).find(p => p.type === 'timeZoneName') || {}).value || '';
  const hasTime = d => !d.dateOnly;
  const fmt = d => d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) +
    (hasTime(d) ? ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) + ' ' + tzShort(d) : '');
  const utc = d => d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  // Friendly labels for the fields that matter most.
  const LABELS = {
    datePosted: 'Posted', first_published: 'First published', updated_at: 'Last updated', published_at: 'Published',
    createdAt: 'Created', updatedAt: 'Updated', publishedAt: 'Published', publishedDate: 'Published',
    validThrough: 'Closes', postedDate: 'Posted', dateCreated: 'Created', jobUpdatedDate: 'Updated',
    recruitingStartDate: 'Recruiting approved', targetEndDate: 'Target close', targetHireDate: 'Target hire',
    postedOn: 'Workday says', startDate: 'Posted', endDate: 'Posting ends', releasedDate: 'Released',
    published: 'Published', created_at: 'Created', closeDate: 'Closes', expiryDate: 'Expires',
    PostedDate: 'Posted', UpdatedDate: 'Last updated',
  };

  // Pull every date-looking field out of an object (one level deep, plus common nests).
  function collect(obj, source, rows, prefix = '') {
    if (!obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && prefix.split('.').length < 2) { collect(v, source, rows, prefix + k + '.'); continue; }
      if (!DATE_KEY.test(k) || SKIP_KEY.test(k) || v == null || typeof v === 'object' || typeof v === 'boolean') continue;
      const d = toDate(v);
      const raw = String(v);
      if (!d && !/ago|day|week|month|today|yesterday/i.test(raw)) continue;   // keep Workday's "Posted 30+ Days Ago"
      rows.push({ source, field: LABELS[k] || (prefix + k), key: prefix + k, date: d, raw });
    }
  }

  // ---------- ATS-specific sources ----------
  let host, path, qs;   // refreshed on every run, because single-page sites change the URL without reloading
  const S = [];

  // Greenhouse (hosted board, or company site with ?gh_jid=)
  S.push(async rows => {
    let board, id;
    let m = (host.endsWith('greenhouse.io') && path.match(/^\/(?:embed\/job_app.*)?([^/]+)\/jobs\/(\d+)/)) || null;
    if (m) { board = m[1]; id = m[2]; }
    if (!id && qs.get('token') && qs.get('for') && host.endsWith('greenhouse.io')) { board = qs.get('for'); id = qs.get('token'); }
    if (!id && qs.get('gh_jid')) {
      id = qs.get('gh_jid');
      const src = [...document.querySelectorAll('iframe[src*="greenhouse"], script[src*="greenhouse"]')].map(e => e.src).join(' ');
      board = (src.match(/[?&]for=([\w-]+)/) || [])[1];
      if (!board) { await new Promise(r => setTimeout(r, 2500)); board = ([...document.querySelectorAll('iframe[src*="greenhouse"]')].map(e => e.src).join(' ').match(/[?&]for=([\w-]+)/) || [])[1]; }
    }
    if (!board || !id) return;
    const eu = host.includes('.eu.') ? 'boards-api.eu.greenhouse.io' : 'boards-api.greenhouse.io';
    const j = await getJSON(`https://${eu}/v1/boards/${board}/jobs/${id}`);
    if (j) { rows.title = rows.title || j.title; collect({ first_published: j.first_published, updated_at: j.updated_at }, 'Greenhouse API', rows); }
  });

  // Lever
  S.push(async rows => {
    const m = host.match(/^jobs\.(eu\.)?lever\.co$/) && path.match(/^\/([^/]+)\/([0-9a-f-]{36})/);
    if (!m) return;
    const j = await getJSON(`https://api.${host.includes('.eu.') ? 'eu.' : ''}lever.co/v0/postings/${m[1]}/${m[2]}`);
    if (j) { rows.title = rows.title || j.text; collect({ createdAt: j.createdAt, updatedAt: j.updatedAt }, 'Lever API', rows); }
  });

  // Ashby (job board API carries publish/update times)
  S.push(async rows => {
    const m = host === 'jobs.ashbyhq.com' && path.match(/^\/([^/]+)\/([0-9a-f-]{36})/);
    if (!m) return;
    const j = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${m[1]}`);
    const job = j && (j.jobs || []).find(x => x.id === m[2] || (x.jobUrl || '').includes(m[2]));
    if (job) { rows.title = rows.title || job.title; collect(job, 'Ashby API', rows); }
  });

  // Workday (CXS JSON behind every myworkdayjobs / myworkdaysite job page)
  S.push(async rows => {
    if (!/myworkday(jobs|site)\.com$/.test(host) || !/\/(job|details)\//.test(path)) return;
    // Clicking a job in Workday's search list opens /details/<slug>; the data lives under /job/<slug>.
    let segs = path.split('/').filter(Boolean).map(x => (x === 'details' ? 'job' : x));
    let tenant;
    if (host.endsWith('myworkdaysite.com')) {                         // /en-US/recruiting/{tenant}/{site}/job/...
      const i = segs.indexOf('recruiting'); if (i < 0) return;
      tenant = segs[i + 1]; segs = segs.slice(i + 2);
    } else {                                                           // {tenant}.wdN.myworkdayjobs.com/en-US/{site}/job/...
      tenant = host.split('.')[0];
      if (/^[a-z]{2}-[A-Z]{2}$/.test(segs[0])) segs = segs.slice(1);
    }
    const j = await getJSON(`${location.origin}/wday/cxs/${tenant}/${segs.join('/')}`);
    const info = j && j.jobPostingInfo;
    if (info) { rows.title = rows.title || info.title; collect({ postedOn: info.postedOn, startDate: info.startDate, endDate: info.endDate }, 'Workday CXS', rows); }
  });

  // BambooHR
  S.push(async rows => {
    const m = host.endsWith('bamboohr.com') && path.match(/\/careers\/(\d+)/);
    if (!m) return;
    const j = await getJSON(`${location.origin}/careers/${m[1]}/detail`);
    const jo = j && j.result && j.result.jobOpening;
    if (jo) { rows.title = rows.title || jo.jobOpeningName; collect({ datePosted: jo.datePosted }, 'BambooHR API', rows); }
  });

  // SmartRecruiters
  S.push(async rows => {
    const m = /smartrecruiters\.com$/.test(host) && path.match(/^\/([^/]+)\/(\d{6,})/);
    if (!m) return;
    const j = await getJSON(`https://api.smartrecruiters.com/v1/companies/${m[1]}/postings/${m[2]}`);
    if (j) { rows.title = rows.title || j.name; collect({ releasedDate: j.releasedDate, createdOn: j.createdOn, updatedOn: j.updatedOn }, 'SmartRecruiters API', rows); }
  });

  // Gem job boards (jobs.gem.com/<board>/<post id>): Gem's public job-board API
  S.push(async rows => {
    const m = /(^|\.)gem\.com$/.test(host) && path.match(/^\/([^/]+)\/([A-Za-z0-9_-]{16,})/);
    if (!m) return;
    const j = await getJSON(`https://api.gem.com/job_board/v0/${m[1]}/job_posts/${m[2]}`);
    if (j) {
      rows.title = rows.title || j.title;
      collect({ first_published: j.first_published_at, updated_at: j.updated_at, created_at: j.created_at }, 'Gem API', rows);
      if (j.requisition_id) rows.push({ source: 'Gem API', field: 'Req ID', key: 'req', date: null, raw: j.requisition_id });
    }
  });

  // Workable
  S.push(async rows => {
    const m = host === 'apply.workable.com' && path.match(/^\/([^/]+)\/j\/([A-Z0-9]+)/i);
    if (!m) return;
    const j = await getJSON(`${location.origin}/api/v2/accounts/${m[1]}/jobs/${m[2]}`);
    if (j) { rows.title = rows.title || j.title; collect({ published: j.published, created_at: j.created_at, updated_at: j.updated_at }, 'Workable API', rows); }
  });

  // Phenom (Thales, Marriott, Siemens, banks...): data object built into the page
  S.push(async rows => {
    const job = W.phApp && W.phApp.ddo && W.phApp.ddo.jobDetail && W.phApp.ddo.jobDetail.data && W.phApp.ddo.jobDetail.data.job;
    if (!job) return;
    rows.title = rows.title || job.title;
    const pick = keys => { const o = {}; keys.forEach(k => { if (job[k] && job[k] !== 'undefined') o[k] = job[k]; }); return o; };
    // Phenom is the careers site; the ATS behind it (where applications go) is in job.ats.
    const ATS = { SUCCESSFACTOR: 'SuccessFactors', SUCCESSFACTORS: 'SuccessFactors', WORKDAY: 'Workday', TALEO: 'Taleo',
      ORACLE: 'Oracle', ICIMS: 'iCIMS', BRASSRING: 'BrassRing', KENEXA: 'BrassRing', SMARTRECRUITERS: 'SmartRecruiters',
      GREENHOUSE: 'Greenhouse', LEVER: 'Lever', AVATURE: 'Avature', CORNERSTONE: 'Cornerstone' };
    const raw = String(job.ats || job.atsName || '').trim();
    const key = raw.toUpperCase().replace(/[^A-Z]/g, '');
    const behind = raw && !/^(undefined|null|phenom)$/i.test(raw)
      ? (ATS[key] || raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase()) : '';
    const src = 'Phenom page data';
    collect(pick(['postedDate', 'dateCreated', 'jobUpdatedDate']), src, rows);
    rows.push({ source: src, field: 'Careers site', key: 'platform', date: null, raw: 'Phenom' });
    if (behind) rows.push({ source: src, field: 'ATS', key: 'ats', date: null, raw: behind });   // shown right under Updated
    collect(pick(['recruitingStartDate', 'targetHireDate', 'targetEndDate', 'closeDate']), src, rows);
  });

  // Eightfold careers sites (Netflix, AmEx, Vodafone...): the site's own job API has created/updated times
  S.push(async rows => {
    const isEF = /(^|\.)eightfold\.ai$/i.test(host) || /eightfold/i.test(document.documentElement.innerHTML.slice(0, 400000));
    if (!isEF) return;
    const pid = (path.match(/\/careers\/job\/(\d+)/) || [])[1] || qs.get('pid');
    if (!pid || !/^\d+$/.test(pid)) return;
    const r = await fetch(`/api/apply/v2/jobs/${pid}`, { credentials: 'same-origin' });
    if (!r.ok) return;
    const j = await r.json();
    rows.title = rows.title || j.posting_name || j.name;
    // Epoch seconds; exactly midnight UTC means a date, not a time.
    const day = t => { if (!t) return null; const iso = new Date(t * 1000).toISOString(); return /T00:00:00/.test(iso) ? iso.slice(0, 10) : t; };
    const src = 'Eightfold job data';
    collect({ createdAt: day(j.t_create), updatedAt: day(j.t_update) }, src, rows);
    rows.push({ source: src, field: 'Careers site', key: 'platform', date: null, raw: 'Eightfold' });
    if (j.ats_job_id) {
      const id = String(j.ats_job_id);
      if (/^JR[-_]?\d+$/i.test(id)) rows.push({ source: src, field: 'ATS', key: 'ats', date: null, raw: 'Workday (likely, from the req ID)' });
      rows.push({ source: src, field: 'ATS req ID', key: 'ats_job_id', date: null, raw: id });
    }
  });

  // UKG Pro / UltiPro Recruiting (recruiting.ultipro.com / .ca, and company boards on *.rec.pro.ukg.net): job data is written into an inline script
  S.push(async rows => {
    if (!/(^|\.)ultipro\.(com|ca)$|(^|\.)ukg\.net$/i.test(host) || !/OpportunityDetail/i.test(path)) return;
    const txt = [...document.scripts].map(x => x.textContent).filter(t => /PostedDate/.test(t)).join('\n');
    if (!txt) return;
    const grab = k => (txt.match(new RegExp('"' + k + '"\\s*:\\s*"([^"]+)"')) || [])[1];
    rows.title = rows.title || grab('Title');
    const o = {}; ['PostedDate', 'UpdatedDate'].forEach(k => { const v = grab(k); if (v) o[k] = v; });
    collect(o, 'UltiPro page data', rows);
    const req = grab('RequisitionNumber');
    if (req) rows.push({ source: 'UltiPro page data', field: 'Req ID', key: 'req', date: null, raw: req });
  });

  // Quarksup (candidate.quarksup.net/<company>/.../postings/<id>): dates from the job data the page loaded
  S.push(async rows => {
    const m = /(^|\.)quarksup\.net$/i.test(host) && path.match(/\/postings\/([A-Za-z0-9]+)/);
    if (!m) return;
    const id = m[1];
    // Find the object in the response that belongs to this posting (the response can hold a whole list).
    let hit = null;
    const lid = id.toLowerCase();
    const visit = (n, depth) => {
      if (hit || !n || typeof n !== 'object' || depth > 8) return;
      if (Array.isArray(n)) { n.forEach(x => visit(x, depth + 1)); return; }
      if (Object.values(n).some(v => (typeof v === 'string' || typeof v === 'number') && String(v).toLowerCase().includes(lid))) { hit = n; return; }
      Object.values(n).forEach(v => visit(v, depth + 1));
    };
    // The listings arrive after the page's settings, sometimes several seconds in: wait for the one with this posting.
    for (let i = 0; i < 40; i++) {
      QUARKS.forEach(j => visit(j, 0));
      if (hit) break;
      await new Promise(r => setTimeout(r, 250));
    }
    // If this posting isn't in the data by its id but only one posting came back, use that one.
    if (!hit) {
      const lists = QUARKS.map(j => Array.isArray(j) ? j : (j && (j.value || j.items || j.data || j.results))).filter(Array.isArray);
      const all = lists.flat().filter(x => x && typeof x === 'object');
      if (all.length === 1) hit = all[0];
    }
    const shape = j => Array.isArray(j) ? `array(${j.length}) of {${Object.keys(j[0] || {}).join(',')}}` : `{${Object.keys(j || {}).join(',')}}`;
    console.info('[Job dates] Quarksup: caught', QUARKS.length, 'response(s):', QUARKS.map(shape).join(' ; '), hit ? '| posting fields: ' + Object.keys(hit).join(',') : '| this posting not found');
    if (!hit) return;
    rows.title = rows.title || hit.title || hit.name || hit.jobTitle;
    const before = rows.length;
    // Quarksup stores calendar days as local midnight in the employer's timezone (e.g. 2026-12-30T23:00Z for 31 Dec in Paris):
    // show them as days, not times.
    const asDay = v => { const d = new Date(v); if (isNaN(d)) return v; if (d.getUTCHours() >= 12) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
    const Q = { publishDate: 'Published', beginDate: 'Job start date', endDate: 'Posting ends' };
    for (const [k, label] of Object.entries(Q)) if (hit[k]) { const raw = asDay(hit[k]); rows.push({ source: 'Quarksup data', field: label, key: k, date: toDate(raw), raw }); }
    if (rows.length === before) collect(hit, 'Quarksup data', rows);
    if (rows.length === before) {   // unfamiliar field names: fall back to any ISO date in the posting
      for (const [k, v] of Object.entries(hit)) if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) rows.push({ source: 'Quarksup data', field: k, key: k, date: toDate(v), raw: v });
    }
    const ref = hit.reference || hit.ref || hit.requisitionNumber || hit.code;
    if (ref && typeof ref !== 'object') rows.push({ source: 'Quarksup data', field: 'Reference', key: 'req', date: null, raw: String(ref) });
  });

  // schema.org JobPosting (Ashby, iCIMS, Manatal/careers-page.com, Taleo, SuccessFactors, Indeed...)
  S.push(async rows => {
    const walk = n => Array.isArray(n) ? n.flatMap(walk) : n && typeof n === 'object' ? [n, ...walk(n['@graph'] || [])] : [];
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      let j; try { j = JSON.parse(s.textContent); } catch (e) { continue; }
      for (const n of walk(j)) {
        if (!/JobPosting/i.test([].concat(n['@type'] || []).join())) continue;
        rows.title = rows.title || n.title;
        collect({ datePosted: n.datePosted, validThrough: n.validThrough }, 'Hidden job data (schema.org)', rows);
      }
    }
  });

  // Last resort: dates written on the page itself
  S.push(async rows => {
    const t = (document.body && document.body.innerText || '').slice(0, 60000);
    const re = /(date posted|posted on|posting date|posted date|published on|date published|posted|closing date|apply by|application deadline)\s*[:\-]?\s*((?:[A-Z][a-z]{2,8}\.? \d{1,2},? \d{4})|(?:\d{1,2} [A-Z][a-z]{2,8},? \d{4})|(?:\d{4}-\d{2}-\d{2})|(?:\d{1,2}\/\d{1,2}\/\d{2,4})|(?:\d+\+? (?:hours?|days?|weeks?|months?) ago)|today|yesterday)/gi;
    const seen = new Set(); let m, n = 0;
    while ((m = re.exec(t)) && n < 4) {
      const key = (m[1] + m[2]).toLowerCase(); if (seen.has(key)) continue; seen.add(key); n++;
      rows.push({ source: 'Page text', field: m[1].replace(/^\w/, c => c.toUpperCase()), key: m[1], date: toDate(m[2]), raw: m[2] });
    }
  });

  // ---------- which ATS is this? ----------
  const SOURCE_ATS = { 'Greenhouse API': 'Greenhouse', 'Lever API': 'Lever', 'Ashby API': 'Ashby', 'Workday CXS': 'Workday',
    'BambooHR API': 'BambooHR', 'SmartRecruiters API': 'SmartRecruiters', 'Workable API': 'Workable', 'UltiPro page data': 'UKG Pro (UltiPro)', 'Gem API': 'Gem', 'Quarksup data': 'Quarksup' };
  // For pages read from schema.org data or page text: recognise the system from the address, then the page's code.
  function detectATS() {
    const h = location.hostname, html = document.documentElement.innerHTML.slice(0, 600000);
    const byHost = [
      [/icims\.com$/, 'iCIMS'], [/taleo\.net$/, 'Taleo'], [/oraclecloud\.com$/, 'Oracle Recruiting Cloud'],
      [/successfactors\.(com|eu)$|sapsf\./, 'SuccessFactors'], [/myworkday(jobs|site)\.com$/, 'Workday'],
      [/greenhouse\.io$/, 'Greenhouse'], [/lever\.co$/, 'Lever'], [/ashbyhq\.com$/, 'Ashby'], [/avature\.net$/, 'Avature'],
      [/jobvite\.com$/, 'Jobvite'], [/smartrecruiters\.com$/, 'SmartRecruiters'], [/workable\.com$/, 'Workable'],
      [/bamboohr\.com$/, 'BambooHR'], [/ultipro\.(com|ca)$|ukg\.net$/, 'UKG Pro (UltiPro)'], [/teamtailor\.com$/, 'Teamtailor'],
      [/recruitee\.com$/, 'Recruitee'], [/personio\.(de|com)$/, 'Personio'], [/breezy\.hr$/, 'Breezy HR'],
      [/applytojob\.com$|jazzhr\.com$/, 'JazzHR'], [/pinpointhq\.com$/, 'Pinpoint'], [/trakstar\.com$/, 'Trakstar Hire'],
      [/paylocity\.com$/, 'Paylocity'], [/dayforcehcm\.com$/, 'Dayforce'], [/adp\.com$/, 'ADP'], [/rippling\.com$/, 'Rippling'],
      [/clearcompany\.com$/, 'ClearCompany'], [/careers-page\.com$/, 'Manatal'], [/eightfold\.ai$/, 'Eightfold'],
      [/brassring\.com$/, 'BrassRing'], [/(^|\.)gem\.com$/, 'Gem'], [/(^|\.)quarksup\.net$/, 'Quarksup'], [/csod\.com$/, 'Cornerstone'], [/hirebridge\.com$/, 'Hirebridge'],
    ];
    for (const [re, name] of byHost) if (re.test(h)) return name;
    const byCode = [
      [/jobs2web|rmkcdn|successfactors/i, 'SuccessFactors'], [/phenompeople|cdn\.phenom/i, 'Phenom'], [/eightfold/i, 'Eightfold'],
      [/icims\.com/i, 'iCIMS'], [/taleo\.net/i, 'Taleo'], [/avature/i, 'Avature'], [/tbcdn\.talentbrew|radancy/i, 'Radancy (TalentBrew)'],
      [/jobvite/i, 'Jobvite'], [/teamtailor/i, 'Teamtailor'], [/myworkdayjobs\.com/i, 'Workday'], [/greenhouse\.io/i, 'Greenhouse'],
      [/jobs\.lever\.co/i, 'Lever'], [/ashbyhq\.com/i, 'Ashby'], [/smartrecruiters/i, 'SmartRecruiters'],
    ];
    for (const [re, name] of byCode) if (re.test(html)) return name;
    return '';
  }

  // ---------- run + render ----------
  async function run() {
    host = location.hostname; path = location.pathname; qs = new URLSearchParams(location.search);
    const rows = [];
    await Promise.all(S.map(f => f(rows).catch(() => {})));
    // de-duplicate identical values from different sources (keep the first, which is the most authoritative)
    const rank = src => src === 'Page text' ? 3 : /schema/.test(src) ? 2 : 1;
    rows.sort((a, b) => rank(a.source) - rank(b.source));
    const out = [], seen = new Set();
    for (const r of rows) {
      const k = r.field + '|' + (r.date ? r.date.toDateString() : r.raw);
      if (seen.has(k)) continue; seen.add(k); out.push(r);
    }
    // Name the ATS for every source that doesn't already say it (Phenom and Eightfold add their own lines).
    if (out.length && !out.some(r => r.field === 'ATS' || r.field === 'Careers site')) {
      const name = SOURCE_ATS[out[0].source] || detectATS();
      if (name) {
        let i = 0; while (i < out.length && out[i].source === out[0].source) i++;
        out.splice(i, 0, { source: out[0].source, field: 'ATS', key: 'ats', date: null, raw: name });
      }
    }
    console.info('[Job dates] checked', location.href, '->', out.length, 'date(s)');
    const apiFound = out.some(r => r.source !== 'Page text');
    // Dates read only from page text are shown only on pages that look like a real posting: a job-ish address
    // AND an "Apply" button or link. Stops false hits on articles, READMEs and search results.
    const hasApply = [...document.querySelectorAll('a, button, input[type="submit"]')].some(e => /^\s*(apply|apply now|apply for this job|easy apply|submit application)\s*$/i.test(e.textContent || e.value || ''));
    if (!apiFound && !(out.length && hasApply && /job|career|position|vacanc|opening/i.test(location.href + document.title))) return remove();
    render(out, rows.title);
  }

  function remove() { document.getElementById('job-post-dates-box')?.remove(); }

  // The box lives in a Shadow DOM so the job site's own CSS can't reach in and scramble it.
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; }
    .box { position: fixed; left: 18px; bottom: 18px; z-index: 2147483647; width: 340px; max-height: 60vh; overflow: auto;
           background: #fff; color: #1a1a1a; border: 1px solid #1F3864; border-radius: 10px;
           box-shadow: 0 4px 16px rgba(0,0,0,.25); font-size: 12px; line-height: 1.45; display: block; }
    .head { display: flex; align-items: center; gap: 8px; background: #1F3864; color: #fff; padding: 7px 10px; cursor: pointer;
            font-weight: 700; font-size: 12px; position: sticky; top: 0; }
    .title { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .btns { flex: 0 0 auto; display: flex; gap: 10px; }
    .btns span { cursor: pointer; opacity: .85; }
    .btns span:hover { opacity: 1; }
    .body { display: block; padding: 6px 10px 8px; }
    .body.hidden, .foot.hidden { display: none; }
    .src { display: block; color: #2E5496; font-weight: 700; font-size: 10.5px; text-transform: uppercase; letter-spacing: .04em;
           margin: 8px 0 2px; }
    .src:first-child { margin-top: 0; }
    .row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 3px 0; border-bottom: 1px dotted #ddd; }
    .row:last-child { border-bottom: 0; }
    .k { flex: 0 0 auto; color: #404040; }
    .v { flex: 1 1 auto; text-align: right; }
    .v b { font-weight: 700; color: #1a1a1a; }
    .ago { color: #666; white-space: nowrap; }
    .empty { color: #666; }
    .btns .copy { font-weight: 600; font-size: 11px; border: 1px solid rgba(255,255,255,.6); border-radius: 4px; padding: 0 5px; }
    .foot { display: block; padding: 5px 10px 7px; border-top: 1px solid #e5e5e5; color: #666; font-size: 10.5px; }
  `;
  
  // Build elements without innerHTML (some sites block it) and keep everything inside a Shadow DOM.
  function el(tag, cls, text, attrs) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }

  function render(rows, title) {
    remove();
    if (window.top !== window && !rows.some(r => r.source !== 'Page text')) return; // inside iframes, only show solid data
    const host = el('div', null, null, { id: 'job-post-dates-box' });
    // Belt and braces: keep the host itself visible even if the page restyles divs.
    host.style.setProperty('all', 'initial', 'important');
    host.style.setProperty('position', 'fixed', 'important');
    host.style.setProperty('left', '18px', 'important');
    host.style.setProperty('bottom', '18px', 'important');
    host.style.setProperty('z-index', '2147483647', 'important');
    host.style.setProperty('display', 'block', 'important');
    const root = host.attachShadow({ mode: 'open' });
    try {
      const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS.replace('position: fixed; left: 18px; bottom: 18px;', 'position: relative;'));
      root.adoptedStyleSheets = [sheet];
    } catch (e) {
      root.appendChild(el('style', null, CSS.replace('position: fixed; left: 18px; bottom: 18px;', 'position: relative;')));
    }
    const box = el('div', 'box');
    const head = el('div', 'head');
    head.appendChild(el('span', 'title', '📅 Job dates' + (title ? ' · ' + title : '')));
    const btns = el('span', 'btns');
    const bCopy = el('span', 'copy', 'Copy', { title: 'Copy these dates and the link' }), bMin = el('span', null, '–', { title: 'Minimise' }), bX = el('span', null, '✕', { title: 'Close' });
    btns.append(bCopy, bMin, bX); head.appendChild(btns);
    const body = el('div', 'body');
    if (!rows.length) body.appendChild(el('div', 'empty', 'No date data found on this page.'));
    let lastSrc = '';
    for (const r of rows) {
      if (r.source !== lastSrc) { body.appendChild(el('div', 'src', r.source)); lastSrc = r.source; }
      const row = el('div', 'row', null, { title: r.key + ' = ' + r.raw + (r.date && hasTime(r.date) ? '  (' + utc(r.date) + ')' : '') });
      row.appendChild(el('span', 'k', r.field));
      const v = el('span', 'v');
      v.appendChild(el('b', null, r.date ? fmt(r.date) : r.raw));
      if (r.date) { v.appendChild(document.createTextNode(' ')); v.appendChild(el('span', 'ago', '(' + ago(r.date) + ')')); }
      row.appendChild(v); body.appendChild(row);
    }
    const anyTime = rows.some(r => r.date && hasTime(r.date));
    const foot = el('div', 'foot', anyTime
      ? `Times in your timezone: ${TZ} (${tzShort()}). Dates without a time are as the employer listed them. Hover a row for UTC.`
      : `Dates are as the employer listed them (no time given). Your timezone: ${TZ} (${tzShort()}).`);
    box.append(head, body, foot); root.appendChild(box);
    bX.addEventListener('click', e => { e.stopPropagation(); remove(); });
    bCopy.addEventListener('click', e => {
      e.stopPropagation();
      const txt = (title ? title + '\n' : '') + location.href + '\n' + rows.map(r => `${r.field}: ${r.date ? fmt(r.date) + ' (' + ago(r.date) + ')' : r.raw}  [${r.source}]`).join('\n');
      const done = ok => { bCopy.textContent = ok ? 'Copied ✓' : 'Copy failed'; setTimeout(() => (bCopy.textContent = 'Copy'), 1500); };
      try {
        if (typeof GM_setClipboard === 'function') { GM_setClipboard(txt, 'text'); done(true); }
        else navigator.clipboard.writeText(txt).then(() => done(true), () => done(false));
      } catch (e) { done(false); }
    });
    const toggle = () => { body.classList.toggle('hidden'); foot.classList.toggle('hidden'); };
    bMin.addEventListener('click', e => { e.stopPropagation(); toggle(); });
    head.addEventListener('click', toggle);
    (document.body || document.documentElement).appendChild(host);
    console.info('[Job dates] shown', rows.length, 'date(s)');
  }

  // Single-page apps (Ashby, Workday, Phenom) change URL without reloading: re-check when it changes.
  let last = '';
  const safeRun = () => run().catch(e => console.error('[Job dates] error', e));
  function tick() { if (location.href !== last) { last = location.href; setTimeout(safeRun, 1200); } }
  // Tampermonkey menu > "Show job dates" forces a re-check on any page.
  if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('Show job dates', safeRun);
  const start = () => { setInterval(tick, 1000); tick(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
