/*
 * Core logic for the IELTS flashcard app.
 * Pure functions only (no DOM), so the same file runs in the browser
 * (as window.FlashLogic) and in Node for the tests (require('./logic.js')).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FlashLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORAGE_KEY = 'ielts-flashcards-v1';
  var DATA_VERSION = 1;
  var MAX_BOX = 5;
  // Leitner boxes: box number -> days until the next review.
  var INTERVALS = { 1: 1, 2: 2, 3: 4, 4: 7, 5: 14 };

  /*
   * Card types. All use the same fields and the same boxes:
   *   word:       word (+ partner) | meaning | example | khmer
   *   paraphrase: word = the common phrase, meaning = its paraphrases "a / b / c", formality
   *   phrase:     word = the IELTS chunk, meaning, useIn (where to use it), example, khmer
   */
  var TYPES = ['word', 'paraphrase', 'phrase'];
  var TYPE_NAMES = { word: 'Word', paraphrase: 'Paraphrase', phrase: 'Phrase' };
  var FORMALITY = ['informal', 'neutral', 'formal'];
  var USE_IN = ['Writing Task 1', 'Writing Task 2', 'Speaking'];
  var DEFAULT_NEW_PER_DAY = 10;
  // "How many cards" for a review or quiz. 0 = all the cards in the tag and type.
  var COUNT_CHOICES = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 0];

  function validCount(n) { return typeof n === 'number' && COUNT_CHOICES.indexOf(n) !== -1; }

  // count cards picked at random from the list (0 = all of them, shuffled)
  function pickCards(cards, count, rng) {
    var all = shuffle(cards, rng);
    return count > 0 ? all.slice(0, count) : all;
  }

  var SEED_TAG = 'week 1';
  var SEED_LINES = [
    'vulnerable (to) | easily hurt or attacked',
    'entitled (to) | having the right to something',
    'rapidly | very quickly',
    'suspicion | a feeling that something is wrong',
    'unregulated | not controlled by rules',
    'alongside | together with; at the same time as',
    'organise | plan; or join together as a group',
    'delicate | easily damaged',
    'hardy | strong; can survive difficult conditions',
    'wealthy | rich',
    'variety | a type of something',
    'altitude | height above the sea',
    'humble | simple, not special',
    'redundancy | a backup so a system keeps working; also losing your job because it is no longer needed',
    'contractor | a person paid for a job, not an employee',
    'category | a group of things of the same type',
    'considerably | a lot',
    'recruitment | finding and hiring new staff',
    'reliable | can be trusted to work well',
    'adapt (to) | change to fit a new situation'
  ];

  /* ---------- Dates (local calendar days as "YYYY-MM-DD") ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function toDateStr(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function todayStr(now) { return toDateStr(now || new Date()); }

  function isDateStr(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }

  function parts(s) { return s.split('-').map(Number); }

  function addDays(s, n) {
    var p = parts(s);
    return toDateStr(new Date(p[0], p[1] - 1, p[2] + n));
  }

  function daysBetween(a, b) {
    var x = parts(a), y = parts(b);
    return Math.round((Date.UTC(y[0], y[1] - 1, y[2]) - Date.UTC(x[0], x[1] - 1, x[2])) / 86400000);
  }

  /* ---------- Words ---------- */

  function normalize(s) {
    return String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase();
  }

  // "adapt (to)" -> { word: "adapt", partner: "to" }
  function parseWordField(text) {
    var t = String(text || '').trim().replace(/\s+/g, ' ');
    var m = t.match(/^(.*?)\s*\(([^()]*)\)$/);
    if (m && m[1].trim()) return { word: m[1].trim(), partner: m[2].trim() };
    return { word: t, partner: '' };
  }

  function formatWord(card) {
    return card.partner ? card.word + ' (' + card.partner + ')' : card.word;
  }

  function parseTags(input) {
    var list = Array.isArray(input) ? input : String(input || '').split(',');
    var seen = {}, out = [];
    list.forEach(function (t) {
      var tag = String(t).trim().replace(/\s+/g, ' ');
      var key = tag.toLowerCase();
      if (tag && !seen[key]) { seen[key] = true; out.push(tag); }
    });
    return out;
  }

  // A card with the same word. With a type, only cards of that type count
  // ("a lot of" can be both a paraphrase card and a phrase card).
  function findDuplicate(cards, word, exceptId, type) {
    var key = normalize(word);
    if (!key) return null;
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].id !== exceptId && normalize(cards[i].word) === key &&
          (!type || cardType(cards[i]) === type)) return cards[i];
    }
    return null;
  }

  /* ---------- Built-in word lists (js/packs.js) ---------- */

  // The new cards that adding these lists would make, list by list. Words you already have
  // (same word and card type) are left out, and a word in two lists is only added once.
  function cardsFromPacks(packs, cards, today) {
    var all = (cards || []).slice();
    return packs.map(function (p) {
      var made = parseBulk(p.text, all, [], today, p.type).cards;
      all = all.concat(made);
      return made;
    });
  }

  // How many different cards a list has, and its tags.
  function packInfo(pack) {
    var r = parseBulk(pack.text, [], [], '2000-01-01', pack.type);
    return { total: r.cards.length, tags: allTags(r.cards).map(function (t) { return t.tag; }) };
  }

  /* ---------- Look up (dictionaryapi.dev) and Cambridge ---------- */

  var DICTIONARY_API = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
  var LOOKUP_TAG = 'looked up';

  function dictionaryUrl(word) {
    return DICTIONARY_API + encodeURIComponent(String(word || '').trim().replace(/\s+/g, ' ').toLowerCase());
  }

  // Cambridge Dictionary page for a word: spaces become "-", notes in brackets are dropped.
  // "Look After (sb)" -> .../english/look-after
  function cambridgeUrl(word) {
    var slug = String(word || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim().toLowerCase().replace(/\s+/g, '-');
    return 'https://dictionary.cambridge.org/dictionary/english/' + encodeURIComponent(slug);
  }

  /**
   * The API answer (an array of entries) -> what the Look up page shows:
   * { word, phonetic, audio: [{label, url}], meanings: [{partOfSpeech, definition, example}] }
   * meanings: at most `max` (default 3), the first meaning of each part of speech first
   * (so "run" shows a verb and a noun, not three verbs), kept in dictionary order.
   * Returns null when there is nothing to show.
   */
  function parseDictionary(data, max) {
    max = max || 3;
    var entries = Array.isArray(data) ? data.filter(function (e) { return e && typeof e === 'object'; }) : [];
    if (!entries.length) return null;
    var str = function (v) { return typeof v === 'string' ? v.trim() : ''; };

    var blocks = [];
    entries.forEach(function (e) {
      (Array.isArray(e.meanings) ? e.meanings : []).forEach(function (m) {
        var defs = (m && Array.isArray(m.definitions) ? m.definitions : []).filter(function (d) { return d && str(d.definition); });
        if (defs.length) blocks.push({ pos: str(m.partOfSpeech), defs: defs });
      });
    });
    var picked = [];
    for (var round = 0; picked.length < max; round++) {
      var any = false;
      for (var b = 0; b < blocks.length && picked.length < max; b++) {
        var d = blocks[b].defs[round];
        if (!d) continue;
        any = true;
        picked.push({ order: b * 1000 + round, partOfSpeech: blocks[b].pos, definition: str(d.definition), example: str(d.example) });
      }
      if (!any) break;
    }
    picked.sort(function (a, b2) { return a.order - b2.order; });
    if (!picked.length) return null;

    var phonetic = '';
    var audio = [];
    entries.forEach(function (e) {
      if (!phonetic) phonetic = str(e.phonetic);
      (Array.isArray(e.phonetics) ? e.phonetics : []).forEach(function (p) {
        if (!p) return;
        if (!phonetic) phonetic = str(p.text);
        var url = str(p.audio);
        if (!/^https:\/\//.test(url)) return;
        var m = /-(uk|us|au)\.mp3$/i.exec(url);
        var label = m ? m[1].toUpperCase() : 'Listen';
        if (!audio.some(function (a) { return a.label === label; })) audio.push({ label: label, url: url });
      });
    });
    // UK and US first, at most two buttons
    var rank = { UK: 0, US: 1, AU: 2, Listen: 3 };
    audio.sort(function (a, b2) { return rank[a.label] - rank[b2.label]; });

    return {
      word: str(entries[0].word),
      phonetic: phonetic,
      audio: audio.slice(0, 2),
      meanings: picked.map(function (p) { return { partOfSpeech: p.partOfSpeech, definition: p.definition, example: p.example }; })
    };
  }

  // A looked-up meaning as a card meaning: "definition. e.g. example"
  function lookupMeaning(m) {
    var def = String(m.definition || '').trim().replace(/[\s.]+$/, '');
    return def + (m.example ? '. e.g. ' + String(m.example).trim() : '');
  }

  /* ---------- Card types ---------- */

  function cardType(card) {
    return card && TYPES.indexOf(card.type) !== -1 ? card.type : 'word';
  }

  // "a large number of / a great deal of / numerous" -> list (repeats and empties dropped)
  function parseSynonyms(text) {
    var seen = {}, out = [];
    String(text || '').split(/[\/\n]/).forEach(function (s) {
      var t = s.trim().replace(/\s+/g, ' ');
      var k = t.toLowerCase();
      if (t && !seen[k]) { seen[k] = true; out.push(t); }
    });
    return out;
  }

  function synonymsOf(card) { return parseSynonyms(card.meaning); }

  function parseFormality(text) {
    var k = normalize(text);
    return FORMALITY.indexOf(k) !== -1 ? k : '';
  }

  /*
   * "Writing Task 2 / Speaking" -> { list: ['Writing Task 2', 'Speaking'], unknown: [] }
   * Also understands short forms: Task 1, WT1, W2, T2, 1, 2, Speaking Part 2, S.
   * Separators: / , ; and "and".
   */
  function parseUseIn(input) {
    var parts = Array.isArray(input) ? input : String(input || '').split(/\s*(?:[\/,;&+]|\band\b)\s*/i);
    var found = {}, unknown = [];
    parts.forEach(function (p) {
      var raw = String(p).trim();
      if (!raw) return;
      var k = raw.toLowerCase().replace(/[\s.\-]+/g, '');
      var m = k.match(/^(?:writing|w)?(?:task|t)?([12])$/);
      if (m) found[USE_IN[Number(m[1]) - 1]] = true;
      else if (/^(?:speaking|speak|s)(?:part[123])?$/.test(k)) found.Speaking = true;
      else unknown.push(raw);
    });
    return { list: USE_IN.filter(function (u) { return found[u]; }), unknown: unknown };
  }

  function cleanAnswer(s) {
    return normalize(s).replace(/^[\s"'“‘]+|[\s"'”’.!?,;:]+$/g, '');
  }

  /*
   * The paraphrase that the typed text matches (any case, outer punctuation ignored),
   * or null. A note in brackets is optional: "numerous (+ plural noun)" accepts "numerous".
   */
  function matchSynonym(typed, synonyms) {
    var t = cleanAnswer(typed);
    if (!t) return null;
    for (var i = 0; i < synonyms.length; i++) {
      var s = synonyms[i];
      if (cleanAnswer(s) === t) return s;
      var bare = s.replace(/\s*\([^()]*\)\s*/g, ' ');
      if (cleanAnswer(bare) === t) return s;
    }
    return null;
  }

  function editDistance(a, b) {
    a = normalize(a); b = normalize(b);
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev.push(j);
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur.push(Math.min(prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), prev[j] + 1, cur[j - 1] + 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  // The listed paraphrase closest to what was typed (for showing spelling mistakes).
  function closestSynonym(typed, synonyms) {
    var best = null, bestD = Infinity;
    synonyms.forEach(function (s) {
      var d = editDistance(typed, s.replace(/\s*\([^()]*\)\s*/g, ' '));
      if (d < bestD) { bestD = d; best = s; }
    });
    return best == null ? null : { synonym: best, distance: bestD };
  }

  // filter: { tag, type } (either may be empty). A plain string is a tag.
  function toFilter(f) {
    if (f && typeof f === 'object') return { tag: f.tag || '', type: f.type || '' };
    return { tag: f || '', type: '' };
  }

  function matchesFilter(card, f) {
    f = toFilter(f);
    return (!f.tag || hasTag(card, f.tag)) && (!f.type || cardType(card) === f.type);
  }

  function filterCards(cards, f) {
    f = toFilter(f);
    return cards.filter(function (c) { return matchesFilter(c, f); });
  }

  function countTypes(cards) {
    var n = { word: 0, paraphrase: 0, phrase: 0 };
    cards.forEach(function (c) { n[cardType(c)]++; });
    return n;
  }

  function allTags(cards) {
    var counts = {};
    var names = {};
    cards.forEach(function (c) {
      (c.tags || []).forEach(function (t) {
        var k = t.toLowerCase();
        counts[k] = (counts[k] || 0) + 1;
        if (!names[k]) names[k] = t;
      });
    });
    return Object.keys(names).sort(function (a, b) {
      return a.localeCompare(b, undefined, { numeric: true });
    }).map(function (k) { return { tag: names[k], count: counts[k] }; });
  }

  function hasTag(card, tag) {
    var k = String(tag).toLowerCase();
    return (card.tags || []).some(function (t) { return t.toLowerCase() === k; });
  }

  /* ---------- Cards ---------- */

  var idCounter = 0;
  function newId() {
    idCounter = (idCounter + 1) % 1e6;
    return 'c' + Date.now().toString(36) + idCounter.toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function makeCard(fields, today, id) {
    var type = cardType(fields);
    return {
      id: id || newId(),
      type: type,
      word: String(fields.word || '').trim(),
      partner: type === 'word' ? String(fields.partner || '').trim() : '',
      meaning: String(fields.meaning || '').trim(),
      example: String(fields.example || '').trim(),
      khmer: String(fields.khmer || '').trim(),
      formality: parseFormality(fields.formality),
      useIn: parseUseIn(fields.useIn || []).list,
      tags: parseTags(fields.tags || []),
      createdAt: today,
      box: 1,
      nextReview: today,       // due straight away (the daily new-card limit may hold it back)
      timesCorrect: 0,
      timesWrong: 0,
      lastReviewed: null,
      firstReviewed: null      // the day it was first graded; counts towards that day's new cards
    };
  }

  // Fill in missing or broken fields, e.g. on cards from an imported file.
  function normalizeCard(raw, today) {
    if (!raw || typeof raw !== 'object') return null;
    var word = String(raw.word || '').trim();
    var meaning = String(raw.meaning || '').trim();
    if (!word || !meaning) return null;
    var box = parseInt(raw.box, 10);
    if (!(box >= 1 && box <= MAX_BOX)) box = 1;
    var count = function (v) { v = parseInt(v, 10); return v >= 0 ? v : 0; };
    var type = cardType(raw);
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
      type: type,
      word: word,
      partner: type === 'word' ? String(raw.partner || '').trim() : '',
      meaning: meaning,
      example: String(raw.example || '').trim(),
      khmer: String(raw.khmer || '').trim(),
      formality: parseFormality(raw.formality),
      useIn: Array.isArray(raw.useIn) ? parseUseIn(raw.useIn).list : [],
      tags: parseTags(raw.tags || []),
      createdAt: isDateStr(raw.createdAt) ? raw.createdAt : today,
      box: box,
      nextReview: isDateStr(raw.nextReview) ? raw.nextReview : today,
      timesCorrect: count(raw.timesCorrect),
      timesWrong: count(raw.timesWrong),
      lastReviewed: isDateStr(raw.lastReviewed) ? raw.lastReviewed : null,
      firstReviewed: isDateStr(raw.firstReviewed) ? raw.firstReviewed : null
    };
  }

  // Never reviewed yet. Only these count towards the daily new-card limit.
  function isNew(card) {
    return !card.firstReviewed && !card.lastReviewed && !card.timesCorrect && !card.timesWrong;
  }

  /* ---------- Leitner scheduling ---------- */

  function isDue(card, today) { return card.nextReview <= today; }

  // Cards due today (by date only, no new-card limit). filter: a tag, or { tag, type }.
  function dueCards(cards, today, filter) {
    var f = toFilter(filter);
    return cards.filter(function (c) { return isDue(c, today) && matchesFilter(c, f); });
  }

  /*
   * What to review today, with the daily limit on new cards.
   * newPerDay: a number, or null for no limit. Every card you have already
   * reviewed is included when due; new cards (never reviewed) only up to the
   * limit, counting new cards already started today in any tag or type.
   * New cards are taken oldest first. Returns:
   *   cards:   the cards to review
   *   fresh:   how many of them are new
   *   waiting: new cards held back for another day by the limit
   *   newToday, limit
   */
  function reviewQueue(cards, today, filter, newPerDay) {
    var f = toFilter(filter);
    var limit = typeof newPerDay === 'number' && newPerDay >= 0 ? newPerDay : null;
    var newToday = cards.filter(function (c) { return c.firstReviewed === today; }).length;
    var old = [], fresh = [];
    cards.forEach(function (c, i) {
      if (!isDue(c, today) || !matchesFilter(c, f)) return;
      if (isNew(c)) fresh.push({ c: c, i: i }); else old.push(c);
    });
    fresh.sort(function (a, b) { return a.c.createdAt < b.c.createdAt ? -1 : a.c.createdAt > b.c.createdAt ? 1 : a.i - b.i; });
    var allowed = limit === null ? fresh.length : Math.max(0, limit - newToday);
    var take = fresh.slice(0, allowed).map(function (x) { return x.c; });
    return {
      cards: old.concat(take),
      fresh: take.length,
      waiting: fresh.length - take.length,
      newToday: newToday,
      limit: limit
    };
  }

  /*
   * Grade one answer and return the updated card (the input is not changed).
   * gotIt = true:  up one box (max 5), next review = today + that box's interval.
   * gotIt = false: back to box 1, next review tomorrow.
   * opts.repeat = true means this is the end-of-session repeat of a card already
   * marked "Again" today. It is practice only: box, date and counts stay as they are.
   */
  function applyGrade(card, gotIt, today, opts) {
    var c = Object.assign({}, card, { tags: (card.tags || []).slice(), lastReviewed: today });
    if (card.useIn) c.useIn = card.useIn.slice();
    if (!c.firstReviewed) c.firstReviewed = today;
    if (opts && opts.repeat) return c;
    if (gotIt) {
      c.box = Math.min((card.box || 1) + 1, MAX_BOX);
      c.timesCorrect = (card.timesCorrect || 0) + 1;
    } else {
      c.box = 1;
      c.timesWrong = (card.timesWrong || 0) + 1;
    }
    c.nextReview = addDays(today, INTERVALS[c.box]);
    return c;
  }

  /* ---------- Review session queue ---------- */

  function createSession(ids) {
    return {
      queue: ids.map(function (id) { return { id: id, repeat: false }; }),
      pos: 0,
      firstTry: { gotIt: 0, again: 0 }
    };
  }

  function sessionCurrent(s) { return s.queue[s.pos] || null; }

  // Records the answer for the current item. "Again" puts the card at the end.
  function sessionAnswer(s, gotIt) {
    var item = s.queue[s.pos];
    if (!item) return null;
    if (!item.repeat) s.firstTry[gotIt ? 'gotIt' : 'again']++;
    if (!gotIt) s.queue.push({ id: item.id, repeat: true });
    s.pos++;
    return item;
  }

  function sessionSkip(s) { s.pos++; }

  function sessionRemaining(s) { return s.queue.length - s.pos; }

  /* ---------- Bulk import ---------- */

  function sameTags(a, b) {
    var x = a.map(function (t) { return t.toLowerCase(); }).sort();
    var y = b.map(function (t) { return t.toLowerCase(); }).sort();
    return x.length === y.length && x.every(function (t, i) { return t === y[i]; });
  }

  /*
   * Lines in a word list that are headings or notes, not cards. They are skipped:
   *   # a note            // a note
   *   PARAPHRASE CARDS (format: phrase | synonyms | example | tag)
   *   PARAPHRASE CARDS        Week 3:              (no "|", all capitals or ending with ":")
   *   phrase | meaning | use in | example | tag      (a row of column names)
   */
  function isHeadingLine(raw, cols) {
    if (/^(#|\/\/)/.test(raw)) return true;
    if (/\bformat\s*:/i.test(raw)) return true;
    // No "|": "PARAPHRASE CARDS" (all capitals) or "Week 3:" (ends with a colon)
    if (cols.length < 2 && (/:$/.test(raw) || (/[A-Z]/.test(raw) && !/[a-z]/.test(raw)))) return true;
    var first = normalize(cols[0]), second = normalize(cols[1] || '');
    return (first === 'word' || first === 'phrase') && /^(meaning|synonyms?|paraphrases?)\b/.test(second);
  }

  // The columns after the fixed ones: the last is the tag, the ones before it are joined.
  function splitTail(cols, from) {
    var rest = cols.slice(from);
    if (rest.length <= 2) return { text: rest[0] || '', tag: rest[1] || '' };
    return { text: rest.slice(0, -1).join(' | '), tag: rest[rest.length - 1] };
  }

  /*
   * One card per line. `type` says which kind of card every line is:
   *   word:       word | meaning | tag
   *               (with more than three columns, the last is the tag and the ones between are the meaning)
   *   paraphrase: phrase | paraphrase 1 / paraphrase 2 / … | example | tag
   *               plus an optional formality column anywhere after the paraphrases:
   *               "informal", "neutral" or "formal"
   *   phrase:     phrase | meaning | use in | example | tag
   *               (use in: Writing Task 1 / Writing Task 2 / Speaking, or empty)
   * Columns at the end may be left out; leave one empty ("| |") to skip it.
   * A tag column can hold several tags: "week 1, reading".
   * `tags` (the "Tags for every line" box) are added to every line's own tags.
   *
   * A card you already have (same word, same type) is updated instead of added again:
   *   - its meaning (or paraphrases) is replaced;
   *   - tags, example, formality, use in and partner are replaced only when the line gives them;
   *   - box, review dates, right/wrong counts and Khmer stay as they are.
   * The same word on several lines: the last line is used.
   * `existing` is not changed. Returns:
   *   cards:     new cards
   *   updates:   [{ card (updated copy), previous, changes: ['meaning'|'partner'|'tags'|'example'|'formality'|'useIn'], line }]
   *   unchanged: [{ line, word }]           existing cards that already match
   *   repeats:   [{ line, usedLine, word }] earlier lines replaced by a later one
   *   errors:    [{ line, text, reason }]
   *   headings:  [{ line, text }]           heading and note lines that were skipped
   */
  function parseBulk(text, existing, tags, today, type) {
    type = TYPES.indexOf(type) !== -1 ? type : 'word';
    var result = { cards: [], updates: [], unchanged: [], repeats: [], errors: [], headings: [] };
    var batchTags = parseTags(tags || []);
    var entries = [];
    var byKey = {};
    // Your cards of this type by word, built once (same match as findDuplicate, much faster
    // for long lists such as the built-in word lists).
    var known = Object.create(null);
    (existing || []).forEach(function (c) {
      if (cardType(c) !== type) return;
      var k = normalize(c.word);
      if (k && !(k in known)) known[k] = c;
    });

    String(text || '').split(/\r?\n/).forEach(function (line, i) {
      var raw = line.trim();
      if (!raw) return;
      var cols = raw.split('|').map(function (s) { return s.trim(); });
      if (isHeadingLine(raw, cols)) { result.headings.push({ line: i + 1, text: raw }); return; }
      var fail = function (reason) { result.errors.push({ line: i + 1, text: raw, reason: reason }); };
      if (cols.length < 2) return fail('missing "|"');
      var entry = { line: i + 1, type: type, word: '', partner: '', meaning: '', example: '', formality: '', useIn: [], tags: [] };
      var tagCol = '';

      if (type === 'word') {
        var w = parseWordField(cols[0]);
        entry.word = w.word;
        entry.partner = w.partner;
        entry.meaning = cols.length >= 3 ? cols.slice(1, -1).join(' | ') : cols[1];
        tagCol = cols.length >= 3 ? cols[cols.length - 1] : '';
        if (!entry.word) return fail('no word');
        if (!entry.meaning) return fail('no meaning');
      } else if (type === 'paraphrase') {
        entry.word = cols[0].replace(/\s+/g, ' ');
        var syns = parseSynonyms(cols[1]);
        entry.meaning = syns.join(' / ');
        var rest = [cols[0], cols[1]];
        cols.slice(2).forEach(function (c) {
          var f = parseFormality(c);
          if (f && !entry.formality) entry.formality = f;
          else rest.push(c);
        });
        var tail = splitTail(rest, 2);
        entry.example = tail.text;
        tagCol = tail.tag;
        if (!entry.word) return fail('no phrase');
        if (!syns.length) return fail('no paraphrases');
      } else {
        entry.word = cols[0].replace(/\s+/g, ' ');
        entry.meaning = cols[1];
        var use = parseUseIn(cols[2] || '');
        if (use.unknown.length) {
          return fail('"' + use.unknown.join(', ') + '" in the "use in" column: write Writing Task 1, Writing Task 2 or Speaking, or leave it empty with "| |"');
        }
        entry.useIn = use.list;
        var tail2 = splitTail(cols, 3);
        entry.example = tail2.text;
        tagCol = tail2.tag;
        if (!entry.word) return fail('no phrase');
        if (!entry.meaning) return fail('no meaning');
      }
      entry.tags = parseTags(parseTags(tagCol).concat(batchTags));
      var key = normalize(entry.word);
      if (byKey.hasOwnProperty(key)) {
        var at = byKey[key];
        result.repeats.push({ line: entries[at].line, usedLine: entry.line, word: entries[at].word });
        entries[at] = entry;          // keep the first line's place, use the last line's content
      } else {
        byKey[key] = entries.length;
        entries.push(entry);
      }
    });

    entries.forEach(function (e) {
      var prev = known[normalize(e.word)] || null;
      if (!prev) {
        result.cards.push(makeCard(e, today));
        return;
      }
      var next = Object.assign({}, prev, { tags: (prev.tags || []).slice(), useIn: (prev.useIn || []).slice() });
      var changes = [];
      if (e.meaning !== prev.meaning) { next.meaning = e.meaning; changes.push('meaning'); }
      if (e.partner && e.partner !== prev.partner) { next.partner = e.partner; changes.push('partner'); }
      if (e.tags.length && !sameTags(e.tags, prev.tags || [])) { next.tags = e.tags; changes.push('tags'); }
      if (e.example && e.example !== prev.example) { next.example = e.example; changes.push('example'); }
      if (e.formality && e.formality !== prev.formality) { next.formality = e.formality; changes.push('formality'); }
      if (e.useIn.length && e.useIn.join('|') !== (prev.useIn || []).join('|')) { next.useIn = e.useIn.slice(); changes.push('useIn'); }
      if (changes.length) result.updates.push({ card: next, previous: prev, changes: changes, line: e.line });
      else result.unchanged.push({ line: e.line, word: prev.word });
    });
    return result;
  }

  function buildSeedCards(today) {
    return parseBulk(SEED_LINES.join('\n'), [], [SEED_TAG], today).cards;
  }

  /* ---------- Spelling check ---------- */

  function checkSpelling(typed, correct) {
    return normalize(typed) !== '' && normalize(typed) === normalize(correct);
  }

  /*
   * Letter-by-letter comparison (case-insensitive), from an edit-distance alignment.
   * Returns a list of parts:
   *   { type: 'ok',      ch }            letter is right
   *   { type: 'wrong',   ch, expected }  typed ch where expected was needed
   *   { type: 'extra',   ch }            typed a letter that should not be there
   *   { type: 'missing', expected }      left out a letter
   */
  function diffSpelling(typed, correct) {
    var a = String(typed || '').trim().replace(/\s+/g, ' ');
    var b = String(correct || '').trim().replace(/\s+/g, ' ');
    var al = a.toLowerCase(), bl = b.toLowerCase();
    var n = a.length, m = b.length, i, j;
    var d = [];
    for (i = 0; i <= n; i++) {
      d.push(new Array(m + 1));
      d[i][0] = i;
    }
    for (j = 0; j <= m; j++) d[0][j] = j;
    for (i = 1; i <= n; i++) {
      for (j = 1; j <= m; j++) {
        var cost = al[i - 1] === bl[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j - 1] + cost, d[i - 1][j] + 1, d[i][j - 1] + 1);
      }
    }
    var out = [];
    i = n; j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (al[i - 1] === bl[j - 1] ? 0 : 1)) {
        out.push(al[i - 1] === bl[j - 1]
          ? { type: 'ok', ch: a[i - 1], expected: b[j - 1] }
          : { type: 'wrong', ch: a[i - 1], expected: b[j - 1] });
        i--; j--;
      } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
        out.push({ type: 'extra', ch: a[i - 1] });
        i--;
      } else {
        out.push({ type: 'missing', expected: b[j - 1] });
        j--;
      }
    }
    return out.reverse();
  }

  /* ---------- Quiz ---------- */

  function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /*
   * The word and its forms with -s, -es, -ed, -ing, -ly, -ies, including the usual
   * spelling changes: organise -> organised/organising, variety -> varieties,
   * humble -> humbly, easy -> easily, stop -> stopped/stopping, oversleep -> overslept,
   * and the singular of a plural (resources -> resource). Lower case, longest first.
   */
  function wordForms(word) {
    var w = String(word || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!w) return [];
    var forms = [];
    var add = function (f) { if (forms.indexOf(f) === -1) forms.push(f); };
    var space = w.indexOf(' ');
    if (space !== -1) {
      var words = w.split(' ');
      // "the lowest point" also matches "lowest point" (e.g. "their lowest point")
      if (words[0] === 'the' && words.length > 1) wordForms(words.slice(1).join(' ')).forEach(add);
      // The first word changes: look after -> looked after, looking after
      var rest = w.slice(space);
      wordForms(words[0]).forEach(function (f) { add(f + rest); });
      // The last word changes: interest rate -> interest rates, natural resources -> natural resource
      var head = w.slice(0, w.lastIndexOf(' ') + 1);
      wordForms(words[words.length - 1]).forEach(function (f) { add(head + f); });
      return forms.sort(function (a, b) { return b.length - a.length; });
    }
    add(w);
    ['s', 'es', 'ed', 'ing', 'ly', 'ies'].forEach(function (s) { add(w + s); });
    var base = w.slice(0, -1);
    if (/e$/.test(w)) {                       // organise -> organised, organising
      add(w + 'd'); add(base + 'ing');
      if (/le$/.test(w)) add(base + 'y');     // humble -> humbly
    }
    if (/[^aeiou]y$/.test(w)) {               // variety -> varieties, varied, easily
      add(base + 'ies'); add(base + 'ied'); add(base + 'ily');
    }
    if (/(^|[^aeiou])[aeiou][bdgklmnprt]$/.test(w)) {   // stop -> stopped, stopping
      var last = w.slice(-1);
      add(w + last + 'ed'); add(w + last + 'ing');
    }
    if (/eep$/.test(w)) add(w.slice(0, -3) + 'ept');          // oversleep -> overslept, keep -> kept
    if (w.length > 4 && /ies$/.test(w)) add(w.slice(0, -3) + 'y');  // activities -> activity
    else if (w.length > 4 && /[^s]s$/.test(w)) add(base);         // resources -> resource (not "loss")
    return forms.sort(function (a, b) { return b.length - a.length; });
  }

  // Replace the word and its forms in text with a blank (whole words only, any case).
  function maskWord(text, word, blank) {
    var forms = wordForms(word);
    if (!text || !forms.length) return text || '';
    var re = new RegExp('(^|[^A-Za-z])(' + forms.map(function (f) {
      return escapeRegExp(f).replace(/ /g, '\\s+');
    }).join('|') + ')(?![A-Za-z])', 'gi');
    return String(text).replace(re, function (_match, pre) { return pre + (blank || '____'); });
  }

  /*
   * Gap-fill question from the card's example sentence.
   * Finds the word in the sentence (also forms like "organised", "adapted",
   * "varieties") and replaces that token with ____. The answer is the token
   * exactly as it appears in the sentence.
   * With no sentence, or when the word isn't in it, the meaning is the clue
   * and the answer is the word itself.
   */
  function buildQuizQuestion(card) {
    var sentence = (card.example || '').trim();
    var word = card.word.trim();
    var type = cardType(card);
    if (type === 'paraphrase') {
      // Show the phrase; any one listed paraphrase is a right answer.
      var syns = synonymsOf(card);
      return {
        cardId: card.id, type: 'paraphrase', cardType: type,
        phrase: word, answers: syns, answer: syns.join(' / '),
        formality: card.formality || ''
      };
    }
    if (sentence && word) {
      var stems = [word];
      var lw = word.toLowerCase();
      if (lw.length >= 4 && /e$/.test(lw)) stems.push(word.slice(0, -1));
      if (lw.length >= 4 && /y$/.test(lw)) stems.push(word.slice(0, -1) + 'i');
      for (var k = 0; k < stems.length; k++) {
        var re = new RegExp('(^|[^A-Za-z])(' + escapeRegExp(stems[k]) + '[A-Za-z]*)', 'i');
        var m = re.exec(sentence);
        if (m) {
          var start = m.index + m[1].length;
          var token = m[2];
          return {
            cardId: card.id,
            type: 'sentence', cardType: type,
            before: sentence.slice(0, start),
            after: sentence.slice(start + token.length),
            answer: token,
            hint: maskWord(card.meaning, word),   // a meaning's "e.g." must not give the word away
            meaning: card.meaning,
            inflected: normalize(token) !== normalize(word)
          };
        }
      }
      // Phrases: also find other forms ("plays a vital role in", "interest rates").
      if (/\s/.test(word)) {
        var forms = wordForms(word);
        var fre = new RegExp('(^|[^A-Za-z])(' + forms.map(function (f) {
          return escapeRegExp(f).replace(/ /g, '\\s+');
        }).join('|') + ')(?![A-Za-z])', 'i');
        var fm = fre.exec(sentence);
        if (fm) {
          var fstart = fm.index + fm[1].length;
          var ftoken = fm[2];
          return {
            cardId: card.id, type: 'sentence', cardType: type,
            before: sentence.slice(0, fstart),
            after: sentence.slice(fstart + ftoken.length),
            answer: ftoken,
            hint: maskWord(card.meaning, word),
            meaning: card.meaning,
            inflected: normalize(ftoken) !== normalize(word)
          };
        }
      }
    }
    return {
      cardId: card.id, type: 'meaning', cardType: type,
      clue: maskWord(card.meaning, word),     // e.g. "a lot. e.g. Use rose ____ in 2026."
      meaning: card.meaning,
      answer: word, partner: card.partner
    };
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // "2026-12-24" -> "24 Dec 2026"
  function longDate(s) {
    var p = parts(s);
    return p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + p[0];
  }

  // Right or wrong for one quiz answer. Paraphrase questions accept any listed paraphrase.
  function checkQuizAnswer(q, typed) {
    if (q.type === 'paraphrase') return matchSynonym(typed, q.answers) !== null;
    return checkSpelling(typed, q.answer);
  }

  // "week 1", "week 1 · Paraphrase", "All cards", "Paraphrase cards"
  function filterLabel(tag, type) {
    if (!type) return tag || 'All cards';
    return tag ? tag + ' · ' + TYPE_NAMES[type] : TYPE_NAMES[type] + ' cards';
  }

  /*
   * Plain-text quiz result for copying:
   *   Quiz 24 Dec 2026 | week 1 | Score 1/3
   *   considerably - wrote: (nothing)
   *   recruitment - wrote: frecruite
   *   rapidly - correct
   *   a lot of - correct: numerous
   *   a lot of (numerous / a great deal of) - wrote: many
   */
  function formatQuizResult(r) {
    var score = r.answers.filter(function (a) { return a && a.correct; }).length;
    var lines = ['Quiz ' + longDate(r.date) + ' | ' + filterLabel(r.tag, r.type) + ' | Score ' + score + '/' + r.questions.length];
    r.questions.forEach(function (q, i) {
      var a = r.answers[i];
      var typed = a && a.typed.trim() ? a.typed.trim() : '';
      if (q.type === 'paraphrase') {
        if (a && a.correct) lines.push(q.phrase + ' - correct: ' + typed);
        else lines.push(q.phrase + ' (' + q.answer + ') - wrote: ' + (typed || '(nothing)'));
      } else if (a && a.correct) lines.push(q.answer + ' - correct');
      else lines.push(q.answer + ' - wrote: ' + (typed || '(nothing)'));
    });
    return lines.join('\n');
  }

  function shuffle(list, rng) {
    var a = list.slice();
    var r = rng || Math.random;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // filter: a tag name ('' for all cards), or { tag, type }.
  // count: how many questions (0 = one for every card).
  function buildQuiz(cards, filter, count, rng) {
    return pickCards(filterCards(cards, filter), count, rng).map(buildQuizQuestion);
  }

  /* ---------- Stats ---------- */

  // Days in a row with at least one review. A streak is still alive today
  // if you reviewed yesterday and have not reviewed yet today.
  function computeStreak(reviewDays, today) {
    var set = {};
    (reviewDays || []).forEach(function (d) { set[d] = true; });
    var day = set[today] ? today : addDays(today, -1);
    var n = 0;
    while (set[day]) { n++; day = addDays(day, -1); }
    return n;
  }

  // newPerDay: the daily new-card limit (a number, or null/undefined for none).
  function computeStats(cards, reviewDays, today, newPerDay) {
    var boxes = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    var correct = 0, wrong = 0, noSentence = 0;
    cards.forEach(function (c) {
      boxes[c.box] = (boxes[c.box] || 0) + 1;
      correct += c.timesCorrect || 0;
      wrong += c.timesWrong || 0;
      if (!c.example) noSentence++;
    });
    var answered = correct + wrong;
    var q = reviewQueue(cards, today, null, newPerDay);
    return {
      total: cards.length,
      due: q.cards.length,
      newWaiting: q.waiting,
      newToday: q.newToday,
      types: countTypes(cards),
      boxes: boxes,
      streak: computeStreak(reviewDays, today),
      reviewedToday: (reviewDays || []).indexOf(today) !== -1,
      correct: correct,
      wrong: wrong,
      accuracy: answered ? Math.round((correct / answered) * 100) : null,
      noSentence: noSentence
    };
  }

  function nextDueDate(cards, today) {
    var next = null;
    cards.forEach(function (c) {
      if (c.nextReview > today && (!next || c.nextReview < next)) next = c.nextReview;
    });
    return next;
  }

  /* ---------- Saved state, backup files ---------- */

  function emptyState() {
    return {
      version: DATA_VERSION, cards: [], reviewDays: [], quizHistory: [],
      // askSentence: open the "write your sentence" form for cards without one (off by default)
      // newPerDay: daily limit on new cards (null = no limit). reviewType / quizType: '' = all card types.
      settings: {
        theme: null, reverse: false, quizTag: null, quizCount: 5, reviewCount: 0, reviewTag: '', askSentence: false,
        newPerDay: DEFAULT_NEW_PER_DAY, reviewType: '', quizType: ''
      }
    };
  }

  function normalizeState(raw, today) {
    var s = emptyState();
    if (!raw || typeof raw !== 'object') return s;
    s.cards = (Array.isArray(raw.cards) ? raw.cards : [])
      .map(function (c) { return normalizeCard(c, today); })
      .filter(Boolean);
    s.reviewDays = (Array.isArray(raw.reviewDays) ? raw.reviewDays : []).filter(isDateStr);
    s.quizHistory = (Array.isArray(raw.quizHistory) ? raw.quizHistory : []).filter(function (q) {
      return q && isDateStr(q.date) && typeof q.score === 'number' && typeof q.total === 'number';
    }).slice(-20);
    if (raw.settings && typeof raw.settings === 'object') {
      if (raw.settings.theme === 'light' || raw.settings.theme === 'dark') s.settings.theme = raw.settings.theme;
      s.settings.reverse = !!raw.settings.reverse;
      if (typeof raw.settings.quizTag === 'string') s.settings.quizTag = raw.settings.quizTag;
      if (validCount(raw.settings.quizCount)) s.settings.quizCount = raw.settings.quizCount;
      if (validCount(raw.settings.reviewCount)) s.settings.reviewCount = raw.settings.reviewCount;
      if (typeof raw.settings.reviewTag === 'string') s.settings.reviewTag = raw.settings.reviewTag;
      s.settings.askSentence = raw.settings.askSentence === true;
      var npd = raw.settings.newPerDay;
      if (npd === null) s.settings.newPerDay = null;
      else if (typeof npd === 'number' && npd >= 1 && npd <= 999 && Math.floor(npd) === npd) s.settings.newPerDay = npd;
      if (TYPES.indexOf(raw.settings.reviewType) !== -1) s.settings.reviewType = raw.settings.reviewType;
      if (TYPES.indexOf(raw.settings.quizType) !== -1) s.settings.quizType = raw.settings.quizType;
    }
    return s;
  }

  /*
   * Load and save through any object with getItem/setItem (window.localStorage
   * in the browser, a fake one in the tests).
   * First run (nothing saved): the 20 seed cards. Saved data that can't be read
   * is copied to a backup key rather than thrown away.
   */
  function createStore(storage, key) {
    key = key || STORAGE_KEY;
    return {
      load: function (today) {
        var text = storage.getItem(key);
        if (text == null) {
          var s = emptyState();
          s.cards = buildSeedCards(today);
          return { state: s, firstRun: true, recovered: false };
        }
        try {
          return { state: normalizeState(JSON.parse(text), today), firstRun: false, recovered: false };
        } catch (e) {
          try { storage.setItem(key + '-unreadable-backup', text); } catch (e2) { /* ignore */ }
          var fresh = emptyState();
          fresh.cards = buildSeedCards(today);
          return { state: fresh, firstRun: false, recovered: true };
        }
      },
      save: function (state) {
        storage.setItem(key, JSON.stringify(state));
      }
    };
  }

  function makeBackup(state, now) {
    return JSON.stringify({
      app: 'ielts-flashcards',
      version: DATA_VERSION,
      exportedAt: (now || new Date()).toISOString(),
      cards: state.cards,
      reviewDays: state.reviewDays,
      quizHistory: state.quizHistory
    }, null, 2);
  }

  // Accepts a backup file from makeBackup, or a plain JSON array of cards.
  function readBackup(text, today) {
    var data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('This file is not valid JSON.'); }
    var rawCards = Array.isArray(data) ? data : (data && Array.isArray(data.cards) ? data.cards : null);
    if (!rawCards) throw new Error('No cards found in this file.');
    var cards = [], skipped = 0;
    rawCards.forEach(function (c) {
      var n = normalizeCard(c, today);
      if (n) cards.push(n); else skipped++;
    });
    var reviewDays = data && Array.isArray(data.reviewDays) ? data.reviewDays.filter(isDateStr) : [];
    var quizHistory = data && Array.isArray(data.quizHistory) ? data.quizHistory : [];
    return { cards: cards, reviewDays: reviewDays, quizHistory: quizHistory, skipped: skipped };
  }

  // Add the imported cards you don't already have (same id, or same word and type = already have).
  function mergeCards(existing, incoming) {
    var ids = {};
    existing.forEach(function (c) { ids[c.id] = true; });
    var result = existing.slice(), added = 0, skipped = 0;
    incoming.forEach(function (c) {
      if (ids[c.id] || findDuplicate(result, c.word, null, cardType(c))) { skipped++; return; }
      ids[c.id] = true;
      result.push(c);
      added++;
    });
    return { cards: result, added: added, skipped: skipped };
  }

  // Remove every card whose id is in ids (an array).
  function removeCards(cards, ids) {
    var drop = {};
    ids.forEach(function (id) { drop[id] = true; });
    return cards.filter(function (c) { return !drop[c.id]; });
  }

  function mergeDays(a, b) {
    var set = {};
    a.concat(b).forEach(function (d) { if (isDateStr(d)) set[d] = true; });
    return Object.keys(set).sort();
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    MAX_BOX: MAX_BOX,
    INTERVALS: INTERVALS,
    SEED_LINES: SEED_LINES,
    SEED_TAG: SEED_TAG,
    TYPES: TYPES,
    TYPE_NAMES: TYPE_NAMES,
    FORMALITY: FORMALITY,
    USE_IN: USE_IN,
    DEFAULT_NEW_PER_DAY: DEFAULT_NEW_PER_DAY,
    COUNT_CHOICES: COUNT_CHOICES,
    LOOKUP_TAG: LOOKUP_TAG,
    cardsFromPacks: cardsFromPacks,
    packInfo: packInfo,
    dictionaryUrl: dictionaryUrl,
    cambridgeUrl: cambridgeUrl,
    parseDictionary: parseDictionary,
    lookupMeaning: lookupMeaning,
    pickCards: pickCards,
    cardType: cardType,
    parseSynonyms: parseSynonyms,
    synonymsOf: synonymsOf,
    parseFormality: parseFormality,
    parseUseIn: parseUseIn,
    matchSynonym: matchSynonym,
    closestSynonym: closestSynonym,
    editDistance: editDistance,
    matchesFilter: matchesFilter,
    filterCards: filterCards,
    countTypes: countTypes,
    isNew: isNew,
    reviewQueue: reviewQueue,
    checkQuizAnswer: checkQuizAnswer,
    filterLabel: filterLabel,
    todayStr: todayStr,
    toDateStr: toDateStr,
    addDays: addDays,
    daysBetween: daysBetween,
    isDateStr: isDateStr,
    normalize: normalize,
    parseWordField: parseWordField,
    formatWord: formatWord,
    parseTags: parseTags,
    findDuplicate: findDuplicate,
    allTags: allTags,
    hasTag: hasTag,
    newId: newId,
    makeCard: makeCard,
    normalizeCard: normalizeCard,
    isDue: isDue,
    dueCards: dueCards,
    applyGrade: applyGrade,
    createSession: createSession,
    sessionCurrent: sessionCurrent,
    sessionAnswer: sessionAnswer,
    sessionSkip: sessionSkip,
    sessionRemaining: sessionRemaining,
    parseBulk: parseBulk,
    buildSeedCards: buildSeedCards,
    checkSpelling: checkSpelling,
    diffSpelling: diffSpelling,
    wordForms: wordForms,
    maskWord: maskWord,
    longDate: longDate,
    formatQuizResult: formatQuizResult,
    buildQuizQuestion: buildQuizQuestion,
    buildQuiz: buildQuiz,
    shuffle: shuffle,
    computeStreak: computeStreak,
    computeStats: computeStats,
    nextDueDate: nextDueDate,
    emptyState: emptyState,
    normalizeState: normalizeState,
    createStore: createStore,
    makeBackup: makeBackup,
    readBackup: readBackup,
    mergeCards: mergeCards,
    removeCards: removeCards,
    mergeDays: mergeDays
  };
});
