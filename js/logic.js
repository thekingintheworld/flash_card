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

  function findDuplicate(cards, word, exceptId) {
    var key = normalize(word);
    if (!key) return null;
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].id !== exceptId && normalize(cards[i].word) === key) return cards[i];
    }
    return null;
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
    return {
      id: id || newId(),
      word: String(fields.word || '').trim(),
      partner: String(fields.partner || '').trim(),
      meaning: String(fields.meaning || '').trim(),
      example: String(fields.example || '').trim(),
      khmer: String(fields.khmer || '').trim(),
      tags: parseTags(fields.tags || []),
      createdAt: today,
      box: 1,
      nextReview: today,       // new cards are due straight away
      timesCorrect: 0,
      timesWrong: 0,
      lastReviewed: null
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
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
      word: word,
      partner: String(raw.partner || '').trim(),
      meaning: meaning,
      example: String(raw.example || '').trim(),
      khmer: String(raw.khmer || '').trim(),
      tags: parseTags(raw.tags || []),
      createdAt: isDateStr(raw.createdAt) ? raw.createdAt : today,
      box: box,
      nextReview: isDateStr(raw.nextReview) ? raw.nextReview : today,
      timesCorrect: count(raw.timesCorrect),
      timesWrong: count(raw.timesWrong),
      lastReviewed: isDateStr(raw.lastReviewed) ? raw.lastReviewed : null
    };
  }

  /* ---------- Leitner scheduling ---------- */

  function isDue(card, today) { return card.nextReview <= today; }

  // Cards due today; with a tag, only the due cards that have that tag.
  function dueCards(cards, today, tag) {
    return cards.filter(function (c) { return isDue(c, today) && (!tag || hasTag(c, tag)); });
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
   * One card per line:
   *   word | meaning
   *   word | meaning | tag          (the tag column can hold several: "week 1, reading")
   * With more than three columns, the last is the tag and the ones between are the meaning.
   * `tags` (the "Tags for these cards" box) are added to every line's own tags.
   *
   * A word you already have is updated instead of added again:
   *   - its meaning is replaced;
   *   - its tags are replaced if the line (or the tags box) gives any, otherwise kept;
   *   - a partner word in brackets replaces its partner, otherwise the partner is kept;
   *   - box, review dates, right/wrong counts, example sentence and Khmer stay as they are.
   * The same word on several lines: the last line is used.
   * `existing` is not changed. Returns:
   *   cards:     new cards
   *   updates:   [{ card (updated copy), previous, changes: ['meaning'|'partner'|'tags'], line }]
   *   unchanged: [{ line, word }]           existing words that already match
   *   repeats:   [{ line, usedLine, word }] earlier lines replaced by a later one
   *   errors:    [{ line, text, reason }]
   */
  function parseBulk(text, existing, tags, today) {
    var result = { cards: [], updates: [], unchanged: [], repeats: [], errors: [] };
    var batchTags = parseTags(tags || []);
    var entries = [];
    var byKey = {};

    String(text || '').split(/\r?\n/).forEach(function (line, i) {
      var raw = line.trim();
      if (!raw) return;
      var cols = raw.split('|').map(function (s) { return s.trim(); });
      if (cols.length < 2) {
        result.errors.push({ line: i + 1, text: raw, reason: 'missing "|"' });
        return;
      }
      var w = parseWordField(cols[0]);
      var meaning = cols.length >= 3 ? cols.slice(1, -1).join(' | ') : cols[1];
      var lineTags = cols.length >= 3 ? parseTags(cols[cols.length - 1]) : [];
      if (!w.word || !meaning) {
        result.errors.push({ line: i + 1, text: raw, reason: !w.word ? 'no word' : 'no meaning' });
        return;
      }
      var entry = { line: i + 1, word: w.word, partner: w.partner, meaning: meaning, tags: parseTags(lineTags.concat(batchTags)) };
      var key = normalize(w.word);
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
      var prev = findDuplicate(existing || [], e.word);
      if (!prev) {
        result.cards.push(makeCard(e, today));
        return;
      }
      var next = Object.assign({}, prev, { tags: (prev.tags || []).slice() });
      var changes = [];
      if (e.meaning !== prev.meaning) { next.meaning = e.meaning; changes.push('meaning'); }
      if (e.partner && e.partner !== prev.partner) { next.partner = e.partner; changes.push('partner'); }
      if (e.tags.length && !sameTags(e.tags, prev.tags || [])) { next.tags = e.tags; changes.push('tags'); }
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
            type: 'sentence',
            before: sentence.slice(0, start),
            after: sentence.slice(start + token.length),
            answer: token,
            hint: maskWord(card.meaning, word),   // a meaning's "e.g." must not give the word away
            meaning: card.meaning,
            inflected: normalize(token) !== normalize(word)
          };
        }
      }
    }
    return {
      cardId: card.id, type: 'meaning',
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

  /*
   * Plain-text quiz result for copying:
   *   Quiz 24 Dec 2026 | week 1 | Score 1/3
   *   considerably - wrote: (nothing)
   *   recruitment - wrote: frecruite
   *   rapidly - correct
   */
  function formatQuizResult(r) {
    var score = r.answers.filter(function (a) { return a && a.correct; }).length;
    var lines = ['Quiz ' + longDate(r.date) + ' | ' + (r.tag || 'All cards') + ' | Score ' + score + '/' + r.questions.length];
    r.questions.forEach(function (q, i) {
      var a = r.answers[i];
      if (a && a.correct) lines.push(q.answer + ' - correct');
      else lines.push(q.answer + ' - wrote: ' + (a && a.typed.trim() ? a.typed.trim() : '(nothing)'));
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

  // tag: a tag name, or '' for all cards.
  function buildQuiz(cards, tag, count, rng) {
    var pool = tag ? cards.filter(function (c) { return hasTag(c, tag); }) : cards.slice();
    return shuffle(pool, rng).slice(0, count).map(buildQuizQuestion);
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

  function computeStats(cards, reviewDays, today) {
    var boxes = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    var correct = 0, wrong = 0, due = 0, noSentence = 0;
    cards.forEach(function (c) {
      boxes[c.box] = (boxes[c.box] || 0) + 1;
      correct += c.timesCorrect || 0;
      wrong += c.timesWrong || 0;
      if (isDue(c, today)) due++;
      if (!c.example) noSentence++;
    });
    var answered = correct + wrong;
    return {
      total: cards.length,
      due: due,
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
      settings: { theme: null, reverse: false, quizTag: null, quizCount: 5, reviewTag: '', askSentence: false }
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
      if (raw.settings.quizCount === 10) s.settings.quizCount = 10;
      if (typeof raw.settings.reviewTag === 'string') s.settings.reviewTag = raw.settings.reviewTag;
      s.settings.askSentence = raw.settings.askSentence === true;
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

  // Add the imported cards you don't already have (same id or same word = already have).
  function mergeCards(existing, incoming) {
    var ids = {};
    existing.forEach(function (c) { ids[c.id] = true; });
    var result = existing.slice(), added = 0, skipped = 0;
    incoming.forEach(function (c) {
      if (ids[c.id] || findDuplicate(result, c.word)) { skipped++; return; }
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
