/* IELTS Flashcards: user interface. Scheduling, parsing and saving live in logic.js. */
(function () {
  'use strict';

  var L = window.FlashLogic;
  // Shown at the bottom of the Stats tab. Change it with each update, together with
  // the ?v= numbers in index.html and CACHE in sw.js (a test checks they match).
  var APP_VERSION = 'v1.0.4';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function today() { return L.todayStr(); }

  function friendlyDate(d) {
    if (!d) return '';
    var diff = L.daysBetween(today(), d);
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    if (diff === -1) return 'yesterday';
    var p = d.split('-').map(Number);
    var date = new Date(p[0], p[1] - 1, p[2]);
    var opts = { weekday: 'short', day: 'numeric', month: 'short' };
    if (p[0] !== new Date().getFullYear()) opts.year = 'numeric';
    return date.toLocaleDateString('en-GB', opts);
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /* ---------- Storage ---------- */

  function memoryStorage() {
    var m = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; }
    };
  }

  var storageOk = true;
  var storage;
  try {
    storage = window.localStorage;
    storage.setItem('__flashcards_test', '1');
    storage.removeItem('__flashcards_test');
  } catch (e) {
    storageOk = false;
    storage = memoryStorage();
  }

  var store = L.createStore(storage);
  var loaded = store.load(today());
  var state = loaded.state;

  function save() {
    try {
      store.save(state);
      return true;
    } catch (e) {
      toast('Could not save. Your browser storage may be full.');
      return false;
    }
  }

  if (loaded.firstRun) save();

  var warning = $('#storageWarning');
  if (!storageOk) {
    warning.textContent = 'Your browser is blocking storage (private mode?), so cards will not be kept after you close this page.';
    warning.hidden = false;
  } else if (loaded.recovered) {
    warning.textContent = 'Your saved cards could not be read, so the starter cards were loaded. The old data was kept in browser storage under "' + L.STORAGE_KEY + '-unreadable-backup".';
    warning.hidden = false;
  }

  function getCard(id) {
    for (var i = 0; i < state.cards.length; i++) if (state.cards[i].id === id) return state.cards[i];
    return null;
  }

  function putCard(card) {
    for (var i = 0; i < state.cards.length; i++) {
      if (state.cards[i].id === card.id) { state.cards[i] = card; return; }
    }
    state.cards.push(card);
  }

  function markReviewDay() {
    var t = today();
    if (state.reviewDays.indexOf(t) === -1) state.reviewDays.push(t);
  }

  /* ---------- Toast ---------- */

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------- Theme ---------- */

  function effectiveTheme() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t) return t;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function updateThemeButton() {
    var dark = effectiveTheme() === 'dark';
    var b = $('#themeToggle');
    b.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    b.title = dark ? 'Light mode' : 'Dark mode';
  }

  $('#themeToggle').addEventListener('click', function () {
    var next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    state.settings.theme = next;
    save();
    updateThemeButton();
  });
  if (state.settings.theme) document.documentElement.setAttribute('data-theme', state.settings.theme);
  updateThemeButton();

  /* ---------- Navigation ---------- */

  var currentView = 'review';

  function showView(name) {
    if (name !== 'cards') stopSelecting(false);
    currentView = name;
    $$('.tab').forEach(function (t) {
      if (t.dataset.view === name) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    $$('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + name; });
    render();
    window.scrollTo(0, 0);
  }

  $$('.tab').forEach(function (t) {
    t.addEventListener('click', function () { showView(t.dataset.view); });
  });

  function render() {
    if (currentView === 'review') renderReview();
    else if (currentView === 'cards') renderCards();
    else if (currentView === 'quiz') renderQuiz();
    else if (currentView === 'lookup') renderLookup();
    else if (currentView === 'stats') renderStats();
  }

  function wordHtml(card) {
    return esc(card.word) + (card.partner ? ' <span class="card-partner">(' + esc(card.partner) + ')</span>' : '');
  }

  function typeOf(card) { return L.cardType(card); }

  // Small label for paraphrase and phrase cards (word cards need none).
  function typeBadge(card) {
    var t = typeOf(card);
    return t === 'word' ? '' : '<span class="badge type-' + t + '">' + L.TYPE_NAMES[t] + '</span>';
  }

  function formalityBadge(card) {
    return card.formality ? '<span class="badge formality">' + esc(card.formality) + '</span>' : '';
  }

  var USE_SHORT = { 'Writing Task 1': 'Task 1', 'Writing Task 2': 'Task 2', 'Speaking': 'Speaking' };

  function useInHtml(card) {
    if (!card.useIn || !card.useIn.length) return '';
    return '<div><div class="back-label">Use it in</div><div class="use-in">' +
      card.useIn.map(function (u) { return '<span class="badge use">' + esc(u) + '</span>'; }).join('') + '</div></div>';
  }

  function synonymListHtml(card, highlight) {
    return '<ul class="syn-list">' + L.synonymsOf(card).map(function (s) {
      return '<li' + (s === highlight ? ' class="hit"' : '') + '>' + esc(s) + '</li>';
    }).join('') + '</ul>';
  }

  // Selects for the card-type filter: "All types (n)", "Word (n)", …
  function typeOptionsHtml(current, countFor, allLabel) {
    return '<option value=""' + (current ? '' : ' selected') + '>' + (allLabel || 'All types') + ' (' + countFor('') + ')</option>' +
      L.TYPES.map(function (t) {
        return '<option value="' + t + '"' + (current === t ? ' selected' : '') + '>' + L.TYPE_NAMES[t] + ' (' + countFor(t) + ')</option>';
      }).join('');
  }

  function tagsHtml(card) {
    if (!card.tags || !card.tags.length) return '';
    return '<div class="card-tags">' + card.tags.map(function (t) {
      return '<span class="badge">' + esc(t) + '</span>';
    }).join('') + '</div>';
  }

  function khmerHtml(card, shown) {
    if (!card.khmer) return '';
    return '<div><button type="button" class="btn small" data-action="toggle-khmer" aria-expanded="' + shown + '">' +
      (shown ? 'Hide Khmer' : 'Show Khmer') + '</button>' +
      '<div class="khmer-box" lang="km"' + (shown ? '' : ' hidden') + ' style="margin-top:8px">' + esc(card.khmer) + '</div></div>';
  }

  function exampleHtml(card) {
    if (card.example) return '<div class="back-example">' + esc(card.example) + '</div>';
    return '<div class="back-example empty">No example sentence yet. ' +
      '<button type="button" class="btn small" data-action="write-sentence">Write one</button></div>';
  }

  /* Spelling: two lines, what you typed and the correct word, wrong letters highlighted. */
  function spellingHtml(typed, correct) {
    var parts = L.diffSpelling(typed, correct);
    var ch = function (c) { return c === ' ' ? '&nbsp;' : esc(c); };
    var typedLine = parts.map(function (p) {
      if (p.type === 'ok') return '<span class="ok">' + ch(p.ch) + '</span>';
      if (p.type === 'wrong') return '<span class="wrong">' + ch(p.ch) + '</span>';
      if (p.type === 'extra') return '<span class="extra">' + ch(p.ch) + '</span>';
      return '<span class="missing" aria-hidden="true">&nbsp;</span>';
    }).join('');
    var correctLine = parts.filter(function (p) { return p.type !== 'extra'; }).map(function (p) {
      if (p.type === 'ok') return '<span class="ok">' + ch(p.expected) + '</span>';
      return '<span class="wrong">' + ch(p.expected) + '</span>';
    }).join('');
    var wrongCount = parts.filter(function (p) { return p.type !== 'ok'; }).length;
    return '<div class="stack">' +
      (typed.trim() ? '<div><div class="back-label">You typed</div><div class="spell" aria-label="' + esc(typed) + '">' + typedLine + '</div></div>' : '') +
      '<div><div class="back-label">Correct spelling</div><div class="spell" aria-label="' + esc(correct) + '">' + correctLine + '</div></div>' +
      (typed.trim() ? '<p class="legend">' + plural(wrongCount, 'letter') + ' to fix: red = wrong letter, crossed out = extra letter, empty underline = missing letter.</p>' : '') +
      '</div>';
  }

  /* ---------- Review ---------- */

  var session = null;
  /*
   * session = {
   *   s: queue from L.createSession, mode: 'normal' | 'reverse',
   *   flipped, khmer, prompted: {cardId: true}, total,
   *   checked: { cardId, typed, correct, at } in reverse mode after "Check"
   * }
   */

  function reviewFilter() { return { tag: reviewTagChoice(), type: state.settings.reviewType || '' }; }

  /*
   * A review goes through every card in the chosen tag and type, in random order,
   * any time: there are no due dates. Got it / Again move the card's box
   * (its level), and the result is shown at the end.
   */
  // ids: review exactly these cards again (the result screen's "Same cards again").
  // Otherwise pick "How many cards" at random from the tag + type.
  function startReview(ids) {
    var pool = L.filterCards(state.cards, reviewFilter());
    var cards = ids
      ? L.shuffle(ids.map(getCard).filter(Boolean))
      : L.pickCards(pool, countChoice('reviewCount'));
    if (!cards.length) return;
    session = {
      ids: cards.map(function (c) { return c.id; }),
      // fewer cards than the tag + type has: the result offers "New set of N"
      limited: ids ? !!(session && session.limited) : cards.length < pool.length,
      s: L.createSession(cards.map(function (c) { return c.id; })),
      mode: state.settings.reverse ? 'reverse' : 'normal',
      flipped: false,
      khmer: false,
      typed: '',             // paraphrase cards: what was typed before flipping
      prompted: {},
      checked: null,
      skipped: 0,
      missed: [],            // ids of cards answered "Again" (first try), for the result
      total: cards.length
    };
    renderReview();
  }

  // "End" in the middle of a review shows the result so far; on the result screen it closes.
  function endReview() {
    var ft = session && session.s.firstTry;
    if (session && !session.finished && L.sessionCurrent(session.s) && ft.gotIt + ft.again > 0) {
      session.finished = true;
      session.checked = null;
      return renderReview();
    }
    session = null;
    renderReview();
  }

  function renderReview() {
    var view = $('#view-review');
    if (!session) return renderReviewHome(view);
    if (session.finished) return renderSessionDone(view);

    if (session.checked) return renderReverseResult(view);

    var item = L.sessionCurrent(session.s);
    while (item && !getCard(item.id)) {      // card was deleted during the session
      L.sessionSkip(session.s);
      item = L.sessionCurrent(session.s);
    }
    if (!item) return renderSessionDone(view);
    var card = getCard(item.id);

    view.innerHTML = sessionBarHtml(item) + (session.mode === 'reverse' ? reverseQuestionHtml(card) : flashcardHtml(card));

    if (session.mode === 'reverse') {
      var input = $('#reverseInput');
      if (input) input.focus({ preventScroll: true });
    }

    // Only when switched on (Review tab): ask for a sentence before reviewing a card without one.
    if (state.settings.askSentence && !card.example && !session.prompted[card.id]) {
      session.prompted[card.id] = true;
      openCardForm(card, { reminder: true });
    }
  }

  function sessionBarHtml(item) {
    var s = session.s;
    var done = s.pos;
    var pct = Math.round((done / s.queue.length) * 100);
    var left = L.sessionRemaining(s);
    return '<div class="session-bar">' +
      '<div class="progress" role="progressbar" aria-label="Session progress" aria-valuemin="0" aria-valuemax="' + s.queue.length + '" aria-valuenow="' + done + '"><div style="width:' + pct + '%"></div></div>' +
      '<span class="session-count">' + left + ' left' + (item && item.repeat ? ' · repeat' : '') + '</span>' +
      (item ? '<button type="button" class="btn small" data-action="skip-card" title="Next word without grading (S)">Skip<kbd class="kbd-hint">S</kbd></button>' : '') +
      '<button type="button" class="btn small ghost" data-action="end-review">End</button>' +
      '</div>';
  }

  // Go to the next word without grading.
  function skipCard() {
    if (!session || session.checked || !L.sessionCurrent(session.s)) return;
    L.sessionSkip(session.s);
    session.skipped++;
    session.flipped = false;
    session.khmer = false;
    session.typed = '';
    renderReview();
  }

  var FRONT_HINT = {
    word: 'Say the meaning in your head, then tap to flip',
    phrase: 'What does it mean, and where would you use it? Tap to flip',
    paraphrase: 'Say or type a paraphrase, then flip'
  };

  // Paraphrase cards: did the typed answer match a listed paraphrase?
  function paraResultHtml(card, typed) {
    if (!typed.trim()) return '';
    var hit = L.matchSynonym(typed, L.synonymsOf(card));
    return hit
      ? '<p class="para-result good">✓ “' + esc(typed.trim()) + '” is on the list.</p>'
      : '<p class="para-result bad">“' + esc(typed.trim()) + '” is not on the list. Compare it with the paraphrases above.</p>';
  }

  function backHtml(card) {
    var t = typeOf(card);
    var head = '<div class="back-word">' + esc(L.formatWord(card)) + ' <span class="badge">Box ' + card.box + '</span>' +
      (t === 'paraphrase' ? ' ' + formalityBadge(card) : '') + '</div>';
    if (t === 'paraphrase') {
      var hit = session.typed ? L.matchSynonym(session.typed, L.synonymsOf(card)) : null;
      return head +
        '<div><div class="back-label">Paraphrases</div>' + synonymListHtml(card, hit) + '</div>' +
        '<div id="paraResult">' + paraResultHtml(card, session.typed) + '</div>' +
        '<div><div class="back-label">Example</div>' + exampleHtml(card) + '</div>';
    }
    return head +
      '<div><div class="back-label">Meaning</div><div class="back-meaning">' + esc(card.meaning) + '</div></div>' +
      (t === 'phrase' ? useInHtml(card) : '') +
      '<div><div class="back-label">My example</div>' + exampleHtml(card) + '</div>' +
      khmerHtml(card, session.khmer);
  }

  function flashcardHtml(card) {
    var f = session.flipped;
    var t = typeOf(card);
    return '<div class="flashcard' + (f ? ' flipped' : '') + '" id="flashcard" role="button" tabindex="0" aria-label="' + (f ? 'Card back. Tap to see the front' : 'Card front. Tap to flip') + '">' +
      '<div class="flashcard-inner">' +
        '<div class="face front"' + (f ? ' aria-hidden="true"' : '') + '>' +
          (t === 'word' ? '' : '<div>' + typeBadge(card) + '</div>') +
          '<div class="card-word' + (t === 'word' ? '' : ' long') + '">' + wordHtml(card) + '</div>' +
          tagsHtml(card) +
          '<p class="tap-hint">' + FRONT_HINT[t] + '<span class="kbd-hint"> (Space)</span></p>' +
        '</div>' +
        '<div class="face back"' + (f ? '' : ' aria-hidden="true"') + '>' + backHtml(card) + '</div>' +
      '</div>' +
    '</div>' +
    (t === 'paraphrase'
      ? '<form id="paraForm" class="para-form" autocomplete="off"' + (f ? ' hidden' : '') + '>' +
          '<input id="paraInput" class="answer-input" type="text" aria-label="Type a paraphrase (optional)" placeholder="Type a paraphrase (optional)" value="' + esc(session.typed) + '" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">' +
        '</form>'
      : '') +
    '<div id="reviewActions">' + reviewActionsHtml() + '</div>';
  }

  function reviewActionsHtml() {
    if (!session.flipped) {
      return '<button type="button" class="btn primary big block" data-action="flip">Show answer</button>';
    }
    return '<div class="grade">' +
      '<button type="button" class="btn bad" data-action="again">Again<kbd class="kbd-hint">1</kbd></button>' +
      '<button type="button" class="btn good" data-action="gotit">Got it<kbd class="kbd-hint">2</kbd></button>' +
      '</div>';
  }

  function flip() {
    if (!session || session.mode !== 'normal' || session.checked) return;
    session.flipped = !session.flipped;
    var el = $('#flashcard');
    if (!el) return;
    // Paraphrase cards: check what was typed, and hide the box while the back is showing.
    var paraForm = $('#paraForm');
    if (paraForm) {
      var item = L.sessionCurrent(session.s);
      var card = item && getCard(item.id);
      if (session.flipped) {
        session.typed = $('#paraInput').value;
        $('#paraInput').blur();
        if (card) {
          var hit = session.typed ? L.matchSynonym(session.typed, L.synonymsOf(card)) : null;
          $$('.syn-list li', el).forEach(function (li) { li.classList.toggle('hit', li.textContent === hit); });
          $('#paraResult').innerHTML = paraResultHtml(card, session.typed);
        }
      }
      paraForm.hidden = session.flipped;
    }
    el.classList.toggle('flipped', session.flipped);
    el.setAttribute('aria-label', session.flipped ? 'Card back. Tap to see the front' : 'Card front. Tap to flip');
    var front = $('.face.front', el), back = $('.face.back', el);
    if (session.flipped) { front.setAttribute('aria-hidden', 'true'); back.removeAttribute('aria-hidden'); }
    else { back.setAttribute('aria-hidden', 'true'); front.removeAttribute('aria-hidden'); }
    $('#reviewActions').innerHTML = reviewActionsHtml();
  }

  // Apply a grade to the current card and move the session on.
  function gradeCurrent(gotIt) {
    var item = L.sessionCurrent(session.s);
    if (!item) return null;
    var card = getCard(item.id);
    var updated = L.applyGrade(card, gotIt, today(), { repeat: item.repeat });
    putCard(updated);
    markReviewDay();
    if (!gotIt && !item.repeat) session.missed.push(card.id);
    L.sessionAnswer(session.s, gotIt);
    save();
    session.flipped = false;
    session.khmer = false;
    session.typed = '';
    return { card: updated, repeat: item.repeat };
  }

  function grade(gotIt) {
    if (!session || session.mode !== 'normal' || !session.flipped) return;
    var r = gradeCurrent(gotIt);
    if (!r) return;
    if (!gotIt) toast('Back to Box 1. You\'ll see it again at the end.');
    else if (!r.repeat) toast('Box ' + r.card.box);
    renderReview();
  }

  function reverseQuestionHtml(card) {
    var t = typeOf(card);
    var clue = t === 'paraphrase'
      ? '<div><div class="back-label">Write a paraphrase for</div><div class="reverse-clue">' + esc(card.word) + '</div></div>' +
        (card.formality ? '<p class="muted">Formality: ' + formalityBadge(card) + '</p>' : '')
      : '<div>' + (t === 'phrase' ? '<div style="margin-bottom:6px">' + typeBadge(card) + '</div>' : '') +
          '<div class="back-label">Meaning</div><div class="reverse-clue">' + esc(L.maskWord(card.meaning, card.word)) + '</div></div>';
    var placeholder = t === 'paraphrase' ? 'Type one paraphrase' : t === 'phrase' ? 'Type the phrase' : 'Type the word';
    return '<div class="panel">' +
      clue +
      (card.partner ? '<p class="muted">Partner word: <b>' + esc(card.partner) + '</b> (type the main word only)</p>' : '') +
      tagsHtml(card) +
      '<form id="reverseForm" class="stack" autocomplete="off">' +
        '<input id="reverseInput" class="answer-input" type="text" aria-label="' + placeholder + '" placeholder="' + placeholder + '" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">' +
        '<div class="grade">' +
          '<button type="button" class="btn" data-action="give-up">Show answer</button>' +
          '<button type="submit" class="btn primary">Check</button>' +
        '</div>' +
      '</form>' +
    '</div>';
  }

  function checkReverse(typed) {
    var item = L.sessionCurrent(session.s);
    if (!item) return;
    var card = getCard(item.id);
    var hit = null, correct;
    if (typeOf(card) === 'paraphrase') {
      hit = L.matchSynonym(typed, L.synonymsOf(card));
      correct = hit !== null;
    } else {
      correct = L.checkSpelling(typed, card.word);
    }
    gradeCurrent(correct);
    session.checked = { cardId: card.id, typed: typed, correct: correct, hit: hit, at: Date.now(), repeat: item.repeat };
    renderReview();
  }

  // Paraphrase answer that wasn't on the list: show the spelling against the closest
  // paraphrase when it looks like a typo of it, then all the paraphrases.
  function paraphraseMissHtml(typed, synonyms) {
    var close = typed.trim() ? L.closestSynonym(typed, synonyms) : null;
    var nearMiss = close && close.distance <= Math.max(2, Math.round(close.synonym.length * 0.3));
    return (nearMiss
      ? '<p class="muted small">Closest paraphrase:</p>' + spellingHtml(typed, close.synonym.replace(/\s*\([^()]*\)\s*/g, ' ').trim())
      : (typed.trim() ? '<p>You typed: <b>' + esc(typed.trim()) + '</b></p>' : ''));
  }

  function renderReverseResult(view) {
    var c = session.checked;
    var card = getCard(c.cardId);
    if (!card) { session.checked = null; return renderReview(); }
    var t = typeOf(card);
    var verdict = c.correct
      ? '<div class="verdict good">Correct!' + (c.repeat ? '' : ' Box ' + card.box) + '</div>'
      : '<div class="verdict bad">' + (c.typed.trim() ? 'Not quite' : (t === 'paraphrase' ? 'The paraphrases are' : 'The answer is')) + '</div>';
    var again = '<p class="muted small">Back to Box 1. You\'ll try it again at the end of this review.</p>';
    var body;
    if (t === 'paraphrase') {
      body = (c.correct ? '' : paraphraseMissHtml(c.typed, L.synonymsOf(card)) + again) +
        '<div><div class="back-label">Paraphrases for “' + esc(card.word) + '”</div>' + synonymListHtml(card, c.hit) + '</div>' +
        (card.formality ? '<p class="muted small">Formality: ' + formalityBadge(card) + '</p>' : '') +
        '<div><div class="back-label">Example</div>' + exampleHtml(card) + '</div>';
    } else {
      body = (c.correct
          ? '<div class="spell"><span class="ok">' + esc(card.word) + '</span></div>'
          : spellingHtml(c.typed, card.word) + again) +
        '<div><div class="back-label">Meaning</div><div>' + esc(card.meaning) + '</div></div>' +
        (t === 'phrase' ? useInHtml(card) : '') +
        '<div><div class="back-label">My example</div>' + exampleHtml(card) + '</div>' +
        khmerHtml(card, session.khmer);
    }
    view.innerHTML = sessionBarHtml(null) +
      '<div class="panel">' + verdict + body + '</div>' +
      '<button type="button" class="btn primary big block" id="nextBtn" data-action="next">Next<kbd class="kbd-hint">Enter</kbd></button>';
    var b = $('#nextBtn');
    if (b) b.focus({ preventScroll: true });
  }

  function nextAfterCheck() {
    if (!session || !session.checked) return;
    if (Date.now() - session.checked.at < 400) return; // the Enter that pressed "Check"
    session.checked = null;
    session.khmer = false;
    renderReview();
  }

  // The result at the end of a review.
  function renderSessionDone(view) {
    var ft = session.s.firstTry;
    var answered = ft.gotIt + ft.again;
    var pct = answered ? Math.round((ft.gotIt / answered) * 100) : 0;
    var missed = session.missed.map(getCard).filter(Boolean);
    view.innerHTML = '<div class="panel hero">' +
      '<div class="hero-label">Review done</div>' +
      '<div class="score-big" id="reviewScore">' + ft.gotIt + '/' + answered + '</div>' +
      '<div class="hero-label">' + (answered ? pct + '% right first time' : 'No cards answered') + '</div>' +
      '<p style="margin-top:16px">Got it: <b>' + ft.gotIt + '</b> · Again: <b>' + ft.again + '</b>' +
        (session.skipped ? ' · Skipped: <b>' + session.skipped + '</b>' : '') + '</p>' +
      '<button type="button" class="btn big" data-action="review-same" id="reviewSameBtn">Same ' + plural(session.ids.length, 'card') + ' again</button>' +
      (session.limited ? '<button type="button" class="btn big" data-action="start-review" id="reviewNewSetBtn">New set of ' + session.ids.length + '</button>' : '') +
      '<button type="button" class="btn primary big" data-action="end-review">Done</button>' +
      '</div>' +
      (missed.length
        ? '<div class="panel"><h3>To work on (' + missed.length + ')</h3><ul class="result-list" id="missedList">' + missed.map(function (c) {
            return '<li><span><b>' + esc(L.formatWord(c)) + '</b> ' + typeBadge(c) + '</span><span class="muted small">' + esc(c.meaning) + '</span></li>';
          }).join('') + '</ul></div>'
        : '');
  }

  // The tag chosen on the Review tab ('' = all tags). A tag that no longer exists falls back to all.
  function reviewTagChoice() {
    var want = state.settings.reviewTag || '';
    if (!want) return '';
    var found = L.allTags(state.cards).filter(function (t) { return t.tag.toLowerCase() === want.toLowerCase(); })[0];
    return found ? found.tag : '';
  }

  // ' in “week 2”', ' (Paraphrase cards)', ' in “week 2” (Phrase cards)' or ''
  function filterWords(tag, type) {
    return (tag ? ' in “' + esc(tag) + '”' : '') + (type ? ' (' + L.TYPE_NAMES[type] + ' cards)' : '');
  }

  // When a tag + type has no cards: say what the tag does have, with buttons to widen the filter.
  function emptyFilterHtml(tag, type, prefix) {
    var inTag = L.filterCards(state.cards, { tag: tag });
    var n = L.countTypes(inTag);
    var have = L.TYPES.filter(function (t) { return n[t]; }).map(function (t) { return n[t] + ' ' + L.TYPE_NAMES[t].toLowerCase(); });
    var msg = 'No ' + (type ? L.TYPE_NAMES[type].toLowerCase() + ' ' : '') + 'cards' + (tag ? ' in “' + esc(tag) + '”' : '') + '.';
    if (type && have.length) msg += ' ' + (tag ? 'This tag has ' : 'You have ') + have.join(', ') + ' cards.';
    return '<div class="empty-filter" id="' + prefix + 'Empty"><p>' + msg + '</p><div class="grade">' +
      (type ? '<button type="button" class="btn" data-action="' + prefix + '-all-types">All types</button>' : '') +
      (tag ? '<button type="button" class="btn" data-action="' + prefix + '-all-tags">All tags</button>' : '') +
      '</div></div>';
  }

  // The saved "How many cards" choice (0 = all).
  function countChoice(key) {
    var n = state.settings[key];
    return L.COUNT_CHOICES.indexOf(n) !== -1 ? n : (key === 'quizCount' ? 5 : 0);
  }

  // <select> options for "How many cards": 5, 10 ... 100, All (N)
  function countOptionsHtml(current, poolSize) {
    return L.COUNT_CHOICES.map(function (n) {
      return '<option value="' + n + '"' + (n === current ? ' selected' : '') + '>' + (n ? n : 'All (' + poolSize + ')') + '</option>';
    }).join('');
  }

  function renderReviewHome(view) {
    var t = today();
    var st = L.computeStats(state.cards, state.reviewDays, t);
    var tag = reviewTagChoice();
    var type = state.settings.reviewType || '';
    var pool = L.filterCards(state.cards, { tag: tag, type: type });
    var reverse = state.settings.reverse;
    var tags = L.allTags(state.cards);
    var count = function (f) { return L.filterCards(state.cards, f).length; };
    var tagSelect = tags.length
      ? '<label for="reviewTag">Tag</label>' +
          '<select id="reviewTag">' +
            '<option value=""' + (tag ? '' : ' selected') + '>All tags (' + count({ type: type }) + ')</option>' +
            tags.map(function (x) {
              return '<option value="' + esc(x.tag) + '"' + (x.tag === tag ? ' selected' : '') + '>' + esc(x.tag) + ' (' + count({ tag: x.tag, type: type }) + ')</option>';
            }).join('') +
          '</select>'
      : '';
    var typeSelect = '<label for="reviewType">Type</label>' +
      '<select id="reviewType">' + typeOptionsHtml(type, function (ty) { return count({ tag: tag, type: ty }); }) + '</select>';
    var where = filterWords(tag, type);
    var howMany = countChoice('reviewCount');
    var take = howMany && howMany < pool.length ? howMany : pool.length;
    var countSelect = '<label for="reviewCount">How many</label>' +
      '<select id="reviewCount">' + countOptionsHtml(howMany, pool.length) + '</select>';
    var body;
    if (!state.cards.length) {
      body = '<p class="muted" style="margin-top:12px">You have no cards. Add some on the Cards tab.</p>';
    } else if (!pool.length) {
      body = emptyFilterHtml(tag, type, 'review');
    } else {
      body = '<button type="button" class="btn primary big" data-action="start-review" id="startReviewBtn">Review ' +
        (take < pool.length ? take + ' of ' + plural(pool.length, 'card') : plural(pool.length, 'card')) + '</button>' +
        (take < pool.length ? '<p class="muted small" style="margin-top:8px">' + take + ' cards picked at random' + where + '.</p>' : '');
    }
    view.innerHTML =
      '<div class="panel hero">' +
        '<div class="review-tag">' + tagSelect + typeSelect + countSelect + '</div>' +
        '<div class="hero-num">' + pool.length + '</div>' +
        '<div class="hero-label">' + (pool.length === 1 ? 'card' : 'cards') + where + '</div>' +
        '<div class="segmented" role="group" aria-label="Review mode" style="margin-top:20px">' +
          '<button type="button" data-action="mode-normal" aria-pressed="' + !reverse + '">Normal</button>' +
          '<button type="button" data-action="mode-reverse" aria-pressed="' + reverse + '">Reverse</button>' +
        '</div>' +
        '<p class="muted small" style="margin-top:8px">' + (reverse
          ? 'See the meaning, type the word or phrase (spelling is checked). Paraphrase cards: type any one paraphrase.'
          : 'See the word, recall the meaning, then flip.') + '</p>' +
        '<label class="switch-row"><input type="checkbox" id="askSentence"' + (state.settings.askSentence ? ' checked' : '') + '>' +
          '<span>Ask me to write an example sentence for cards that have none</span></label>' +
        body +
      '</div>' +
      '<div class="mini-stats">' +
        '<div><b>' + st.streak + '</b><span>day streak</span></div>' +
        '<div><b>' + st.total + '</b><span>cards</span></div>' +
        '<div><b>' + st.noSentence + '</b><span>need a sentence</span></div>' +
      '</div>';
  }

  $('#view-review').addEventListener('click', function (e) {
    var a = e.target.closest('[data-action]');
    var action = a && a.dataset.action;
    if (action === 'start-review') return startReview();
    if (action === 'review-same') return startReview(session.ids);
    if (action === 'review-all-types') { state.settings.reviewType = ''; save(); return renderReview(); }
    if (action === 'review-all-tags') { state.settings.reviewTag = ''; save(); return renderReview(); }
    if (action === 'end-review') return endReview();
    if (action === 'skip-card') return skipCard();
    if (action === 'mode-normal' || action === 'mode-reverse') {
      state.settings.reverse = action === 'mode-reverse';
      save();
      return renderReview();
    }
    if (action === 'flip') return flip();
    if (action === 'again') return grade(false);
    if (action === 'gotit') return grade(true);
    if (action === 'give-up') return checkReverse('');
    if (action === 'next') return nextAfterCheck();
    if (action === 'toggle-khmer') {
      session.khmer = !session.khmer;
      var box = a.parentNode.querySelector('.khmer-box');
      box.hidden = !session.khmer;
      a.textContent = session.khmer ? 'Hide Khmer' : 'Show Khmer';
      a.setAttribute('aria-expanded', String(session.khmer));
      return;
    }
    if (action === 'write-sentence') {
      var id = session.checked ? session.checked.cardId : (L.sessionCurrent(session.s) || {}).id;
      var card = id && getCard(id);
      if (card) openCardForm(card, { reminder: true });
      return;
    }
    if (e.target.closest('#flashcard')) flip();
  });

  $('#view-review').addEventListener('change', function (e) {
    if (e.target.id === 'askSentence') {
      state.settings.askSentence = e.target.checked;
      save();
      return;
    }
    if (e.target.id === 'reviewTag') state.settings.reviewTag = e.target.value;
    else if (e.target.id === 'reviewType') state.settings.reviewType = e.target.value;
    else if (e.target.id === 'reviewCount') state.settings.reviewCount = Number(e.target.value);
    else return;
    save();
    renderReview();
  });

  $('#view-review').addEventListener('submit', function (e) {
    if (e.target.id === 'paraForm') {     // Enter in the paraphrase box: flip to check
      e.preventDefault();
      if (!session.flipped) flip();
      return;
    }
    if (e.target.id !== 'reverseForm') return;
    e.preventDefault();
    var typed = $('#reverseInput').value;
    if (!typed.trim()) {
      toast('Type the word first, or tap "Show answer".');
      $('#reverseInput').focus();
      return;
    }
    checkReverse(typed);
  });

  /* ---------- Add / edit card form ---------- */

  var cardDialog = $('#cardDialog');
  var form = $('#cardForm');
  var formCtx = null; // { card, reminder, ack, saved, type, formality, useIn }

  var FORM_TEXT = {
    word: { word: 'Word', meaning: 'Meaning in simple English', example: 'My example sentence', meaningPh: '' },
    paraphrase: { word: 'Phrase', meaning: 'Paraphrases (2–4)', example: 'Example sentence', meaningPh: 'a large number of / a great deal of / numerous' },
    phrase: { word: 'Phrase', meaning: 'Meaning', example: 'Example sentence', meaningPh: '' }
  };

  function pressOne(group, attr, value) {
    $$('button', group).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value)); });
  }

  // Show the fields for the chosen card type.
  function setFormType(type) {
    formCtx.type = type;
    pressOne($('#f-type'), 'data-type', type);
    var tx = FORM_TEXT[type];
    $('#f-wordLabel').textContent = tx.word;
    $('#f-meaningLabel').textContent = tx.meaning;
    $('#f-exampleLabel').textContent = tx.example;
    $('#f-meaningHint').hidden = type !== 'paraphrase';
    $('#f-meaning').placeholder = tx.meaningPh;
    $('#f-word').placeholder = type === 'paraphrase' ? 'e.g. a lot of' : type === 'phrase' ? 'e.g. play a vital role in' : '';
    $('#fld-partner').hidden = type !== 'word';
    $('#fld-khmer').hidden = type === 'paraphrase';
    $('#fld-formality').hidden = type !== 'paraphrase';
    $('#fld-usein').hidden = type !== 'phrase';
    checkDuplicate();
  }

  function setFormality(f) {
    formCtx.formality = f;
    pressOne($('#f-formality'), 'data-formality', f);
  }

  function renderUseIn() {
    $$('#f-useIn .chip').forEach(function (b) {
      b.setAttribute('aria-pressed', String(formCtx.useIn.indexOf(b.dataset.use) !== -1));
    });
  }

  $('#f-type').addEventListener('click', function (e) {
    var b = e.target.closest('[data-type]');
    if (b && formCtx) { setFormType(b.dataset.type); resetAck(); }
  });
  $('#f-formality').addEventListener('click', function (e) {
    var b = e.target.closest('[data-formality]');
    if (b && formCtx) setFormality(b.dataset.formality);
  });
  $('#f-useIn').addEventListener('click', function (e) {
    var b = e.target.closest('[data-use]');
    if (!b || !formCtx) return;
    var i = formCtx.useIn.indexOf(b.dataset.use);
    if (i === -1) formCtx.useIn.push(b.dataset.use); else formCtx.useIn.splice(i, 1);
    formCtx.useIn = L.parseUseIn(formCtx.useIn).list;   // keep the usual order
    renderUseIn();
  });

  // opts.type: the type for a new card (default: word)
  function openCardForm(card, opts) {
    opts = opts || {};
    formCtx = { card: card, reminder: !!opts.reminder, ack: '', saved: false, type: 'word', formality: '', useIn: card && card.useIn ? card.useIn.slice() : [] };
    form.reset();
    $('#cardDialogTitle').textContent = card ? (opts.reminder ? 'Add your sentence' : 'Edit card') : 'Add card';
    $('#sentenceReminder').hidden = !opts.reminder;
    $('#f-word').value = card ? card.word : '';
    updateFormCambridge();
    $('#f-partner').value = card ? card.partner : '';
    $('#f-meaning').value = card ? card.meaning : '';
    setFormType(card ? typeOf(card) : (L.TYPES.indexOf(opts.type) !== -1 ? opts.type : 'word'));
    setFormality(card ? card.formality || '' : '');
    renderUseIn();
    $('#f-example').value = card ? card.example : '';
    $('#f-khmer').value = card ? card.khmer : '';
    $('#f-tags').value = card ? card.tags.join(', ') : '';
    $('#deleteCardBtn').hidden = !card || opts.reminder;
    $('#skipSentenceBtn').hidden = !opts.reminder;
    $('#saveCardBtn').textContent = opts.reminder ? 'Save & continue' : 'Save';
    $('#formError').hidden = true;
    $('#exampleWarning').hidden = true;
    renderTagChips();
    checkDuplicate();
    var meta = $('#cardMeta');
    if (card) {
      meta.hidden = false;
      meta.innerHTML = 'Box ' + card.box + ' · right ' + card.timesCorrect + ', wrong ' + card.timesWrong + ' · added ' + esc(friendlyDate(card.createdAt));
    } else {
      meta.hidden = true;
    }
    if (!cardDialog.open) cardDialog.showModal();
    var focusEl = opts.reminder ? $('#f-example') : $('#f-word');
    setTimeout(function () { focusEl.focus(); }, 30);
  }

  function renderTagChips() {
    var current = L.parseTags($('#f-tags').value).map(function (t) { return t.toLowerCase(); });
    var tags = L.allTags(state.cards);
    $('#tagChips').innerHTML = tags.map(function (t) {
      var on = current.indexOf(t.tag.toLowerCase()) !== -1;
      return '<button type="button" class="chip" data-tag="' + esc(t.tag) + '" aria-pressed="' + on + '">' + esc(t.tag) + '</button>';
    }).join('');
  }

  $('#tagChips').addEventListener('click', function (e) {
    var chip = e.target.closest('.chip');
    if (!chip) return;
    var tag = chip.dataset.tag;
    var tags = L.parseTags($('#f-tags').value);
    var i = tags.map(function (t) { return t.toLowerCase(); }).indexOf(tag.toLowerCase());
    if (i === -1) tags.push(tag); else tags.splice(i, 1);
    $('#f-tags').value = tags.join(', ');
    renderTagChips();
  });
  $('#f-tags').addEventListener('input', renderTagChips);

  function wordFields() {
    var w = $('#f-word').value.trim().replace(/\s+/g, ' ');
    if (formCtx && formCtx.type !== 'word') return { word: w, partner: '' };
    var partner = $('#f-partner').value.trim();
    // "adapt (to)" typed in the word box: split it.
    if (!partner) {
      var p = L.parseWordField(w);
      w = p.word; partner = p.partner;
    }
    return { word: w, partner: partner };
  }

  function checkDuplicate() {
    var w = wordFields().word;
    var dup = L.findDuplicate(state.cards, w, formCtx && formCtx.card ? formCtx.card.id : null, formCtx ? formCtx.type : 'word');
    var el = $('#dupWarning');
    if (dup) {
      el.innerHTML = '“' + esc(dup.word) + '” is already in your cards: <i>' + esc(dup.meaning) + '</i>';
      el.hidden = false;
    } else {
      el.hidden = true;
    }
    return dup;
  }

  $('#f-word').addEventListener('input', function () { checkDuplicate(); resetAck(); updateFormCambridge(); });

  // "Open in Cambridge" under the word in the card form; follows what you type.
  function updateFormCambridge() {
    var w = $('#f-word').value.trim();
    var link = $('#f-cambridge');
    link.hidden = !w;
    link.href = w ? L.cambridgeUrl(w) : '#';
    link.setAttribute('aria-label', 'Open “' + w + '” in the Cambridge Dictionary (new tab)');
  }
  $('#f-example').addEventListener('input', function () { $('#exampleWarning').hidden = true; resetAck(); });

  function resetAck() {
    if (!formCtx) return;
    formCtx.ack = '';
    $('#saveCardBtn').textContent = formCtx.reminder ? 'Save & continue' : 'Save';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('#formError');
    var wf = wordFields();
    var type = formCtx.type;
    var meaning = $('#f-meaning').value.trim();
    if (type === 'paraphrase') meaning = L.parseSynonyms(meaning).join(' / ');
    var fields = {
      type: type,
      word: wf.word,
      partner: wf.partner,
      meaning: meaning,
      example: $('#f-example').value.trim(),
      khmer: $('#f-khmer').value.trim(),
      formality: type === 'paraphrase' ? formCtx.formality : '',
      useIn: type === 'phrase' ? formCtx.useIn.slice() : [],
      tags: L.parseTags($('#f-tags').value)
    };
    var missing = [];
    if (!fields.word) missing.push(type === 'word' ? 'word' : 'phrase');
    if (!fields.meaning) missing.push(type === 'paraphrase' ? 'paraphrases' : 'meaning');
    if (formCtx.reminder && !fields.example) missing.push('example sentence (or tap "Skip for now")');
    if (missing.length) {
      err.textContent = 'Please fill in the ' + missing.join(' and ') + '.';
      err.hidden = false;
      return;
    }
    err.hidden = true;

    // Warnings: the first press shows them, a second press saves anyway.
    var warnings = [];
    var dup = checkDuplicate();
    if (dup) warnings.push('dup:' + L.normalize(fields.word));
    if (!fields.example) {
      warnings.push('noexample');
      var ew = $('#exampleWarning');
      ew.textContent = 'You haven\'t written an example sentence. Press "Save anyway" to save without it, and you\'ll be reminded when you review.';
      ew.hidden = false;
    }
    var sig = warnings.join('|');
    if (sig && formCtx.ack !== sig) {
      formCtx.ack = sig;
      $('#saveCardBtn').textContent = 'Save anyway';
      if (dup) $('#f-word').focus();
      return;
    }

    var isNew = !formCtx.card;
    var card;
    if (isNew) {
      card = L.makeCard(fields, today());
    } else {
      card = Object.assign({}, formCtx.card, fields);
    }
    putCard(card);
    formCtx.saved = true;
    save();
    toast(isNew ? 'Card added: ' + L.formatWord(card) : 'Saved');
    cardDialog.close();
  });

  $('#skipSentenceBtn').addEventListener('click', function () { cardDialog.close(); });

  $('#deleteCardBtn').addEventListener('click', function () {
    var card = formCtx && formCtx.card;
    if (!card) return;
    if (!window.confirm('Delete “' + L.formatWord(card) + '”? This cannot be undone.')) return;
    state.cards = state.cards.filter(function (c) { return c.id !== card.id; });
    save();
    formCtx.saved = true;
    toast('Deleted ' + L.formatWord(card));
    cardDialog.close();
  });

  cardDialog.addEventListener('close', function () {
    // The close event arrives a moment after close(). If the form was opened again
    // in between (a quick tap on another card), this event is stale: leave the new form alone.
    if (cardDialog.open) return;
    var ctx = formCtx;
    formCtx = null;
    if (!ctx) return;
    if (ctx.reminder) {
      // Saved: show the card again with its new sentence. Skipped: it's already on screen.
      if (ctx.saved && currentView === 'review') renderReview();
    } else {
      render();
    }
  });

  /* ---------- Cards list ---------- */

  var cardFilter = { q: '', tag: '', type: '', sort: 'az' };
  // Select mode: tap cards to pick several, then delete them together.
  var selected = null;      // null = not selecting; otherwise { id: true } for picked cards
  var shownIds = [];        // ids in the list as currently filtered

  function startSelecting() {
    selected = {};
    document.body.classList.add('selecting');
    renderCards();
  }

  function stopSelecting(rerender) {
    if (!selected) return;
    selected = null;
    document.body.classList.remove('selecting');
    if (rerender !== false && currentView === 'cards') renderCards();
  }

  function selectedIds() { return selected ? Object.keys(selected) : []; }

  function updateSelectBar() {
    var bar = $('#selectBar');
    if (!bar) return;
    var n = selectedIds().length;
    var allShown = shownIds.length > 0 && shownIds.every(function (id) { return selected[id]; });
    $('#selectCount').textContent = n + ' selected';
    var all = $('#selectAllBtn');
    all.textContent = allShown ? 'Clear' : 'Select all';
    all.disabled = !shownIds.length;
    var del = $('#deleteSelectedBtn');
    del.disabled = !n;
    del.textContent = n ? 'Delete ' + n : 'Delete';
  }

  function deleteSelected() {
    var ids = selectedIds();
    if (!ids.length) return;
    var words = ids.map(function (id) { return getCard(id); }).filter(Boolean).map(L.formatWord);
    var list = words.slice(0, 6).join(', ') + (words.length > 6 ? ' and ' + (words.length - 6) + ' more' : '');
    if (!window.confirm('Delete ' + plural(ids.length, 'card') + '?\n\n' + list + '\n\nThis cannot be undone. Export a backup first if you might want them back.')) return;
    state.cards = L.removeCards(state.cards, ids);
    save();
    toast('Deleted ' + plural(ids.length, 'card'));
    stopSelecting();
  }

  function renderCards() {
    var view = $('#view-cards');
    var tags = L.allTags(state.cards);
    if (cardFilter.tag && cardFilter.tag !== '__nosentence' &&
        !tags.some(function (t) { return t.tag.toLowerCase() === cardFilter.tag.toLowerCase(); })) {
      cardFilter.tag = '';
    }
    var noSentence = state.cards.filter(function (c) { return !c.example; }).length;
    view.innerHTML =
      '<div class="panel compact" id="dataPanel">' +
        '<h3>Import and backup</h3>' +
        '<button type="button" class="btn primary block packs-open" data-action="packs" id="packsBtn">Add built-in word lists</button>' +
        '<div class="data-actions">' +
          '<button type="button" class="btn" data-action="bulk">Bulk import</button>' +
          '<button type="button" class="btn" data-action="bulk-file">Import .txt file</button>' +
          '<button type="button" class="btn" data-action="export">Export backup</button>' +
          '<button type="button" class="btn" data-action="import">Import backup</button>' +
        '</div>' +
        '<p class="muted small">Cards are saved in this browser only. Export a backup now and then; import it to move cards to another device.</p>' +
      '</div>' +
      '<div class="toolbar">' +
        '<input type="search" id="cardSearch" placeholder="Search cards" aria-label="Search words or meanings" value="' + esc(cardFilter.q) + '" autocapitalize="off">' +
        '<button type="button" class="btn" data-action="select-mode" aria-pressed="' + !!selected + '">' + (selected ? 'Done' : 'Select') + '</button>' +
        '<button type="button" class="btn primary" data-action="add-card">+ Add</button>' +
      '</div>' +
      '<div class="filters">' +
        '<select id="cardType" aria-label="Filter by card type">' +
          typeOptionsHtml(cardFilter.type, function (ty) { return ty ? L.countTypes(state.cards)[ty] : state.cards.length; }) +
        '</select>' +
        '<select id="cardTag" aria-label="Filter by tag">' +
          '<option value="">All tags</option>' +
          tags.map(function (t) {
            return '<option value="' + esc(t.tag) + '"' + (cardFilter.tag === t.tag ? ' selected' : '') + '>' + esc(t.tag) + ' (' + t.count + ')</option>';
          }).join('') +
          '<option value="__nosentence"' + (cardFilter.tag === '__nosentence' ? ' selected' : '') + '>Needs a sentence (' + noSentence + ')</option>' +
        '</select>' +
        '<select id="cardSort" aria-label="Sort cards">' +
          [['az', 'A–Z'], ['newest', 'Newest first'], ['box', 'Lowest box']].map(function (o) {
            return '<option value="' + o[0] + '"' + (cardFilter.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<p class="muted small" id="cardCount"></p>' +
      '<ul class="card-list" id="cardList"></ul>' +
      (selected
        ? '<div class="select-bar" id="selectBar" role="region" aria-label="Selected cards">' +
            '<button type="button" class="icon-btn" data-action="select-cancel" aria-label="Stop selecting">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
            '<span class="select-count" id="selectCount" aria-live="polite">0 selected</span>' +
            '<button type="button" class="btn small" id="selectAllBtn" data-action="select-all">Select all</button>' +
            '<button type="button" class="btn small danger" id="deleteSelectedBtn" data-action="delete-selected" disabled>Delete</button>' +
          '</div>'
        : '');
    renderCardList();
  }

  function renderCardList() {
    var q = L.normalize(cardFilter.q);
    var list = state.cards.filter(function (c) {
      if (cardFilter.type && typeOf(c) !== cardFilter.type) return false;
      if (cardFilter.tag === '__nosentence') { if (c.example) return false; }
      else if (cardFilter.tag && !L.hasTag(c, cardFilter.tag)) return false;
      if (!q) return true;
      return [c.word, c.partner, c.meaning, c.example, c.khmer].some(function (f) {
        return L.normalize(f).indexOf(q) !== -1;
      });
    });
    var byWord = function (a, b) { return a.word.localeCompare(b.word, 'en', { sensitivity: 'base' }); };
    var sorters = {
      az: byWord,
      newest: function (a, b) { return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0; },
      box: function (a, b) { return a.box - b.box || byWord(a, b); }
    };
    list.sort(sorters[cardFilter.sort] || byWord);

    shownIds = list.map(function (c) { return c.id; });
    if (selected) {
      // Never delete cards that are hidden by the search or filter.
      var shown = {};
      shownIds.forEach(function (id) { shown[id] = true; });
      Object.keys(selected).forEach(function (id) { if (!shown[id]) delete selected[id]; });
      updateSelectBar();
    }

    $('#cardCount').textContent = list.length === state.cards.length
      ? plural(state.cards.length, 'card')
      : list.length + ' of ' + plural(state.cards.length, 'card');

    var ul = $('#cardList');
    if (!list.length) {
      ul.innerHTML = '<li class="empty-state">' + (state.cards.length ? 'No cards match.' : 'No cards yet. Tap “+ Add” or use Bulk import.') + '</li>';
      return;
    }
    ul.innerHTML = list.map(function (c) {
      var on = !!(selected && selected[c.id]);
      return '<li class="card-row' + (selected ? '' : ' has-cam') + '"><button type="button" class="card-item' + (selected ? ' selecting' : '') + (on ? ' checked' : '') + '" data-id="' + esc(c.id) + '"' +
          (selected ? ' role="checkbox" aria-checked="' + on + '"' : '') + '>' +
        (selected ? '<span class="check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' : '') +
        '<span class="card-item-body">' +
        '<span class="card-item-top"><span class="card-item-word">' + esc(L.formatWord(c)) + '</span>' + typeBadge(c) + formalityBadge(c) + '</span>' +
        '<span class="card-item-meaning">' + esc(c.meaning) + '</span>' +
        '<span class="card-item-badges">' +
          '<span class="badge">Box ' + c.box + '</span>' +
          (c.useIn || []).map(function (u) { return '<span class="badge use">' + esc(USE_SHORT[u]) + '</span>'; }).join('') +
          (c.example ? '' : '<span class="badge warn">Needs sentence</span>') +
          c.tags.map(function (tag) { return '<span class="badge">' + esc(tag) + '</span>'; }).join('') +
        '</span>' +
        '</span>' +
      '</button>' + (selected ? '' : camLinkHtml(c.word)) + '</li>';
    }).join('');
  }

  $('#view-cards').addEventListener('input', function (e) {
    if (e.target.id === 'cardSearch') { cardFilter.q = e.target.value; renderCardList(); }
  });
  $('#view-cards').addEventListener('change', function (e) {
    if (e.target.id === 'cardType') { cardFilter.type = e.target.value; renderCardList(); }
    if (e.target.id === 'cardTag') { cardFilter.tag = e.target.value; renderCardList(); }
    if (e.target.id === 'cardSort') { cardFilter.sort = e.target.value; renderCardList(); }
  });
  $('#view-cards').addEventListener('click', function (e) {
    if (e.target.closest('.cam-link')) return; // opens Cambridge in a new tab
    var item = e.target.closest('.card-item');
    if (item && selected) {
      var id = item.dataset.id;
      if (selected[id]) delete selected[id]; else selected[id] = true;
      item.classList.toggle('checked', !!selected[id]);
      item.setAttribute('aria-checked', String(!!selected[id]));
      updateSelectBar();
      return;
    }
    if (item) { openCardForm(getCard(item.dataset.id)); return; }
    var a = e.target.closest('[data-action]');
    if (!a) return;
    if (a.dataset.action === 'select-mode') { if (selected) stopSelecting(); else startSelecting(); }
    if (a.dataset.action === 'select-cancel') stopSelecting();
    if (a.dataset.action === 'select-all') {
      var allShown = shownIds.length && shownIds.every(function (sid) { return selected[sid]; });
      if (allShown) selected = {};
      else shownIds.forEach(function (sid) { selected[sid] = true; });
      renderCardList();
    }
    if (a.dataset.action === 'delete-selected') deleteSelected();
    if (a.dataset.action === 'add-card') openCardForm(null, { type: cardFilter.type });
    if (a.dataset.action === 'bulk') openBulk();
    if (a.dataset.action === 'packs') openPacks();
    if (a.dataset.action === 'bulk-file') $('#bulkFile').click();
    if (a.dataset.action === 'export') exportBackup();
    if (a.dataset.action === 'import') $('#backupFile').click();
  });

  /* ---------- Bulk import ---------- */

  var bulkDialog = $('#bulkDialog');
  var bulkResult = null;
  var bulkType = 'word';

  var BULK_HELP = {
    word: {
      help: 'One card per line. The tag is optional; a partner word goes in brackets.',
      format: 'word | meaning | tag\nadapt (to) | change to fit | week 1',
      note: 'A word you already have gets the new meaning (and tag, if given) instead of a second card. Your progress and sentences are kept.',
      placeholder: 'rapidly | very quickly | week 1\ncope (with) | deal with something difficult | week 2'
    },
    paraphrase: {
      help: 'One card per line. Separate the paraphrases with /. Example and tag are optional. You can add a formality column (informal, neutral or formal) anywhere after the paraphrases.',
      format: 'phrase | paraphrase 1 / paraphrase 2 | example | tag\na lot of | a large number of / a great deal of / numerous | formal | Numerous studies show this. | week 3',
      note: 'A phrase you already have as a paraphrase card gets the new paraphrases (and example, formality and tag, if given). Your progress is kept.',
      placeholder: 'a lot of | a large number of / a great deal of / numerous | formal | Numerous studies show this. | week 3\nget better | improve / make progress | neutral | | week 3'
    },
    phrase: {
      help: 'One card per line. "Use in" is Writing Task 1, Writing Task 2 or Speaking (separate several with /). Leave a column empty with "| |".',
      format: 'phrase | meaning | use in | example | tag\nplay a vital role in | be very important for | Writing Task 2 | Teachers play a vital role in society. | week 3',
      note: 'A phrase you already have as a phrase card gets the new meaning (and use in, example and tag, if given). Your progress is kept.',
      placeholder: 'play a vital role in | be very important for | Writing Task 2 / Speaking | Teachers play a vital role in society. | week 3\nthere was a sharp rise in | something went up fast | Task 1 | There was a sharp rise in sales in 2020. | week 3'
    }
  };

  function setBulkType(type) {
    bulkType = type;
    pressOne($('#bulkType'), 'data-type', type);
    var h = BULK_HELP[type];
    $('#bulkHelp').textContent = h.help;
    $('#bulkFormat').textContent = h.format;
    $('#bulkNote').textContent = h.note;
    $('#bulkText').placeholder = h.placeholder;
    updateBulkPreview();
  }

  $('#bulkType').addEventListener('click', function (e) {
    var b = e.target.closest('[data-type]');
    if (b) setBulkType(b.dataset.type);
  });

  function openBulk() {
    $('#bulkText').value = '';
    $('#bulkTags').value = '';
    $('#bulkFileNote').hidden = true;
    setBulkType(cardFilter.type || bulkType);
    bulkDialog.showModal();
    setTimeout(function () { $('#bulkText').focus(); }, 30);
  }

  // A .txt file with one "word | meaning | tag" per line: load it into the Bulk import box.
  $('#bulkFileBtn').addEventListener('click', function () { $('#bulkFile').click(); });
  $('#bulkFile').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast('That file is too big (over 2 MB).'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result).replace(/^\uFEFF/, '');   // drop a byte-order mark
      if (!bulkDialog.open) openBulk();
      $('#bulkText').value = text;
      var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).length;
      var note = $('#bulkFileNote');
      note.textContent = 'Loaded ' + file.name + ' (' + plural(lines, 'line') + '). Check the preview below, then press Import.';
      note.hidden = false;
      updateBulkPreview();
    };
    reader.onerror = function () { toast('Could not read that file.'); };
    reader.readAsText(file);
  });

  function updateBulkPreview() {
    var text = $('#bulkText').value;
    bulkResult = L.parseBulk(text, state.cards, L.parseTags($('#bulkTags').value), today(), bulkType);
    var r = bulkResult;
    var el = $('#bulkPreview');
    var list = function (items, fn) {
      return '<ul>' + items.slice(0, 8).map(fn).join('') + (items.length > 8 ? '<li>… and ' + (items.length - 8) + ' more</li>' : '') + '</ul>';
    };
    var tagText = function (tags) { return tags.length ? tags.map(esc).join(', ') : '(none)'; };
    if (!text.trim()) {
      el.innerHTML = '';
    } else {
      var kind = bulkType === 'word' ? 'new card' : 'new ' + bulkType + ' card';
      var html = '<b>' + plural(r.cards.length, kind) + ' · ' + r.updates.length + ' to update</b>';
      if (r.updates.length) {
        html += '<p>Cards you already have will be updated. ' + (bulkType === 'word' ? 'Your progress, example sentences and Khmer stay the same' : 'Your progress stays the same') + ':</p>' +
          list(r.updates, function (u) {
            var parts = [];
            var has = function (k) { return u.changes.indexOf(k) !== -1; };
            if (has('meaning')) parts.push((bulkType === 'paraphrase' ? 'paraphrases' : 'meaning') + ' → “' + esc(u.card.meaning) + '”');
            if (has('partner')) parts.push('partner → ' + esc(u.card.partner));
            if (has('formality')) parts.push('formality → ' + esc(u.card.formality));
            if (has('useIn')) parts.push('use in → ' + esc(u.card.useIn.join(', ')));
            if (has('example')) parts.push('example → “' + esc(u.card.example) + '”');
            if (has('tags')) parts.push('tags ' + tagText(u.previous.tags) + ' → ' + tagText(u.card.tags));
            return '<li><b>' + esc(L.formatWord(u.previous)) + '</b>: ' + parts.join('; ') + '</li>';
          });
      }
      if (r.unchanged.length) {
        html += '<p>' + plural(r.unchanged.length, 'word') + ' already up to date: ' +
          r.unchanged.slice(0, 12).map(function (u) { return esc(u.word); }).join(', ') + (r.unchanged.length > 12 ? ', …' : '') + '</p>';
      }
      if (r.repeats.length) {
        html += '<p>On more than one line (the last line is used):</p>' +
          list(r.repeats, function (x) { return '<li>' + esc(x.word) + ': line ' + x.line + ' replaced by line ' + x.usedLine + '</li>'; });
      }
      if (r.headings.length) {
        html += '<p class="muted small" id="bulkHeadings">Skipped ' + plural(r.headings.length, 'heading line') + ' (not cards): line ' +
          r.headings.slice(0, 10).map(function (h) { return h.line; }).join(', ') + (r.headings.length > 10 ? ', …' : '') + '</p>';
      }
      if (r.errors.length) {
        html += '<p>' + plural(r.errors.length, 'line') + ' not understood:</p>' +
          list(r.errors, function (er) { return '<li>Line ' + er.line + ': ' + esc(er.text) + ' (' + esc(er.reason) + ')</li>'; });
      }
      el.innerHTML = html;
    }
    var btn = $('#bulkImportBtn');
    var n = r.cards.length, u = r.updates.length;
    btn.disabled = !n && !u;
    btn.textContent = n && u ? 'Add ' + n + ', update ' + u
      : n ? 'Import ' + plural(n, 'card')
      : u ? 'Update ' + plural(u, 'card')
      : 'Import';
  }

  $('#bulkText').addEventListener('input', updateBulkPreview);
  $('#bulkTags').addEventListener('input', updateBulkPreview);

  $('#bulkForm').addEventListener('submit', function (e) {
    e.preventDefault();
    updateBulkPreview();
    var r = bulkResult;
    if (!r || (!r.cards.length && !r.updates.length)) return;
    r.cards.forEach(function (c) { state.cards.push(c); });
    r.updates.forEach(function (u) { putCard(u.card); });
    save();
    var msg = [];
    if (r.cards.length) msg.push('Added ' + plural(r.cards.length, 'card'));
    if (r.updates.length) msg.push((msg.length ? 'updated ' : 'Updated ') + plural(r.updates.length, 'card'));
    toast(msg.join(', ') + '.');
    bulkDialog.close();
    render();
  });

  /* ---------- Built-in word lists ---------- */

  // js/packs.js (about 140 KB) is only downloaded when the Word lists box is opened.
  var packsDialog = $('#packsDialog');
  var packsLoading = null;
  var packInfoCache = {};
  var packsMsg = '';

  function loadPacks() {
    if (window.FLASH_PACKS) return Promise.resolve(window.FLASH_PACKS);
    if (!packsLoading) {
      packsLoading = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'js/packs.js?v=' + APP_VERSION.replace(/^v/, '');
        s.onload = function () { window.FLASH_PACKS ? resolve(window.FLASH_PACKS) : reject(new Error('empty')); };
        s.onerror = function () { s.remove(); reject(new Error('load failed')); };
        document.head.appendChild(s);
      });
      packsLoading.catch(function () { packsLoading = null; }); // try again next time
    }
    return packsLoading;
  }

  function openPacks() {
    packsMsg = '';
    $('#packsBody').innerHTML = '<p class="muted" id="packsLoading">Loading the word lists…</p>';
    if (!packsDialog.open) packsDialog.showModal();
    loadPacks().then(renderPacks, function () {
      $('#packsBody').innerHTML = '<p class="field-warn" id="packsError">Couldn’t load the word lists. Check your internet and try again.</p>';
    });
  }

  function packInfo(p) {
    return packInfoCache[p.id] || (packInfoCache[p.id] = L.packInfo(p));
  }

  function renderPacks() {
    var packs = window.FLASH_PACKS || [];
    var t = today();
    var allNew = L.cardsFromPacks(packs, state.cards, t).reduce(function (n, list) { return n + list.length; }, 0);
    $('#packsBody').innerHTML =
      (packsMsg ? '<p class="lookup-msg good" id="packsMsg">' + esc(packsMsg) + '</p>' : '') +
      '<ul class="pack-list" id="packList">' + packs.map(function (p) {
        var info = packInfo(p);
        var fresh = L.cardsFromPacks([p], state.cards, t)[0].length;
        return '<li class="pack" data-pack="' + esc(p.id) + '">' +
          '<div class="pack-info">' +
            '<span class="pack-name">' + esc(p.name) + '<span class="badge type-' + p.type + '">' + L.TYPE_NAMES[p.type] + '</span></span>' +
            '<span class="muted small">' + plural(info.total, 'card') + ' · ' + plural(info.tags.length, 'tag') + ': ' + esc(info.tags.slice(0, 4).join(', ')) + (info.tags.length > 4 ? '…' : '') + '</span>' +
            (fresh
              ? '<span class="pack-new">' + fresh + (fresh === info.total ? ' new' : ' new · ' + (info.total - fresh) + ' already in your cards') + '</span>'
              : '<span class="pack-new done">All in your cards ✓</span>') +
          '</div>' +
          (fresh
            ? '<button type="button" class="btn" data-action="pack-add" data-pack="' + esc(p.id) + '">Add ' + fresh + '</button>'
            : '<button type="button" class="btn" disabled>Added ✓</button>') +
        '</li>';
      }).join('') + '</ul>' +
      (allNew
        ? '<button type="button" class="btn primary big block" data-action="packs-add-all" id="packsAddAll">Add all lists (' + plural(allNew, 'new card') + ')</button>'
        : '<button type="button" class="btn big block" id="packsAddAll" disabled>You have every word in these lists ✓</button>');
  }

  function addPacks(packs, label) {
    var made = L.cardsFromPacks(packs, state.cards, today());
    var n = 0;
    made.forEach(function (list) { list.forEach(function (c) { state.cards.push(c); n++; }); });
    if (!n) return renderPacks();
    save();
    packsMsg = 'Added ' + plural(n, 'card') + ' from ' + label + '. Find them on the Cards tab, or review them by tag.';
    render();
    renderPacks();
  }

  packsDialog.addEventListener('click', function (e) {
    var a = e.target.closest('[data-action]');
    if (!a || !window.FLASH_PACKS) return;
    if (a.dataset.action === 'pack-add') {
      var p = window.FLASH_PACKS.filter(function (x) { return x.id === a.dataset.pack; })[0];
      if (p) addPacks([p], '“' + p.name + '”');
    } else if (a.dataset.action === 'packs-add-all') {
      addPacks(window.FLASH_PACKS, 'all the lists');
    }
  });

  /* ---------- Backup export / import ---------- */

  function exportBackup() {
    var blob = new Blob([L.makeBackup(state)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'ielts-flashcards-backup-' + today() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Backup saved: ' + plural(state.cards.length, 'card'));
  }

  var restoreDialog = $('#restoreDialog');
  var pendingRestore = null;

  $('#backupFile').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        pendingRestore = L.readBackup(String(reader.result), today());
      } catch (err) {
        toast(err.message);
        return;
      }
      var r = pendingRestore;
      var newOnes = L.mergeCards(state.cards, r.cards).added;
      $('#restoreSummary').innerHTML = 'This file has <b>' + plural(r.cards.length, 'card') + '</b>' +
        (r.skipped ? ' (' + r.skipped + ' broken ' + (r.skipped === 1 ? 'entry' : 'entries') + ' ignored)' : '') + '. ' +
        plural(newOnes, 'of them is', 'of them are') + ' not in your cards yet.' +
        '<br><span class="muted small">You have ' + plural(state.cards.length, 'card') + ' now.</span>';
      $('#restoreMergeBtn').disabled = !newOnes;
      $('#restoreReplaceBtn').disabled = !r.cards.length;
      restoreDialog.showModal();
    };
    reader.onerror = function () { toast('Could not read that file.'); };
    reader.readAsText(file);
  });

  $('#restoreMergeBtn').addEventListener('click', function () {
    if (!pendingRestore) return;
    var m = L.mergeCards(state.cards, pendingRestore.cards);
    state.cards = m.cards;
    state.reviewDays = L.mergeDays(state.reviewDays, pendingRestore.reviewDays);
    save();
    toast('Added ' + plural(m.added, 'card') + (m.skipped ? ', skipped ' + m.skipped + ' you already have' : ''));
    pendingRestore = null;
    restoreDialog.close();
    render();
  });

  $('#restoreReplaceBtn').addEventListener('click', function () {
    if (!pendingRestore) return;
    if (!window.confirm('Replace all ' + plural(state.cards.length, 'card') + ' with the ' + pendingRestore.cards.length + ' in this file? Your current cards and progress will be gone.')) return;
    var backup = L.normalizeState({
      cards: pendingRestore.cards,
      reviewDays: pendingRestore.reviewDays,
      quizHistory: pendingRestore.quizHistory,
      settings: state.settings
    }, today());
    state.cards = backup.cards;
    state.reviewDays = backup.reviewDays;
    state.quizHistory = backup.quizHistory;
    session = null;
    quiz = null;
    save();
    toast('Restored ' + plural(state.cards.length, 'card'));
    pendingRestore = null;
    restoreDialog.close();
    render();
  });

  /* ---------- Quiz ---------- */

  var quiz = null;
  // quiz = { questions, index, answers: [{typed, correct}], checkedAt, tag, type, finished }

  function quizTagChoice() {
    var tags = L.allTags(state.cards);
    var want = state.settings.quizTag;
    if (want === '') return '';
    if (want && tags.some(function (t) { return t.tag === want; })) return want;
    var w1 = tags.filter(function (t) { return t.tag.toLowerCase() === L.SEED_TAG; })[0];
    return w1 ? w1.tag : '';
  }

  function quizTypeChoice() { return state.settings.quizType || ''; }

  function quizPool(tag, type) {
    return L.filterCards(state.cards, { tag: tag, type: type === undefined ? quizTypeChoice() : type });
  }

  function renderQuiz() {
    var view = $('#view-quiz');
    if (!quiz) return renderQuizSetup(view);
    if (quiz.finished) return renderQuizScore(view);
    var q = quiz.questions[quiz.index];
    var ans = quiz.answers[quiz.index];
    var n = quiz.questions.length;
    var pct = Math.round((quiz.index / n) * 100);
    var html = '<div class="session-bar">' +
      '<div class="progress" role="progressbar" aria-label="Quiz progress" aria-valuemin="0" aria-valuemax="' + n + '" aria-valuenow="' + quiz.index + '"><div style="width:' + pct + '%"></div></div>' +
      '<span class="session-count">Question ' + (quiz.index + 1) + ' of ' + n + '</span>' +
      '<button type="button" class="btn small ghost" data-action="quit-quiz">End</button>' +
      '</div><div class="panel">';

    var isPhrase = q.cardType === 'phrase';
    var placeholder = 'Type the missing word';
    if (q.type === 'paraphrase') {
      placeholder = 'Type one paraphrase';
      html += '<div class="back-label">Write a paraphrase for</div>' +
        '<p class="reverse-clue">' + esc(q.phrase) + '</p>' +
        (q.formality ? '<p class="muted">Formality: <span class="badge formality">' + esc(q.formality) + '</span></p>' : '') +
        '<p class="muted small">Any one of the paraphrases on the card is right.</p>';
    } else if (q.type === 'sentence') {
      if (isPhrase) placeholder = 'Type the missing phrase';
      var filled = ans ? '<span class="gap">' + esc(q.answer) + '</span>' : '<span class="gap blank" aria-label="blank">____</span>';
      html += '<div class="back-label">Fill the gap' + (isPhrase ? ' with a phrase' : '') + '</div>' +
        '<p class="gap-sentence">' + esc(q.before) + filled + esc(q.after) + '</p>' +
        '<p class="muted">Meaning: ' + esc(q.hint) + '</p>' +
        (q.inflected && !ans ? '<p class="muted small">Write it in the form that fits the sentence.</p>' : '');
    } else {
      if (isPhrase) placeholder = 'Type the phrase';
      html += '<div class="back-label">Which ' + (isPhrase ? 'phrase' : 'word') + ' means…</div>' +
        '<p class="reverse-clue">' + esc(q.clue) + '</p>' +
        (q.partner ? '<p class="muted">Partner word: <b>' + esc(q.partner) + '</b></p>' : '') +
        '<p class="muted small">No example sentence for this card yet, so the meaning is the clue.</p>';
    }

    if (!ans) {
      html += '<form id="quizForm" class="stack" autocomplete="off">' +
        '<input id="quizInput" class="answer-input" type="text" aria-label="Your answer" placeholder="' + placeholder + '" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">' +
        '<div class="grade">' +
          '<button type="button" class="btn" data-action="quiz-skip">I don\'t know</button>' +
          '<button type="submit" class="btn primary">Check</button>' +
        '</div></form></div>';
    } else {
      if (q.type === 'paraphrase') {
        var hit = L.matchSynonym(ans.typed, q.answers);
        html += (ans.correct
            ? '<div class="verdict good">Correct!</div>'
            : '<div class="verdict bad">' + (ans.typed.trim() ? 'Not quite' : 'The paraphrases are') + '</div>' + paraphraseMissHtml(ans.typed, q.answers)) +
          '<div><div class="back-label">' + (ans.correct ? 'All the paraphrases' : 'Right answers') + '</div><ul class="syn-list">' +
            q.answers.map(function (a) { return '<li' + (a === hit ? ' class="hit"' : '') + '>' + esc(a) + '</li>'; }).join('') +
          '</ul></div>';
      } else {
        html += (ans.correct
            ? '<div class="verdict good">Correct!</div>'
            : '<div class="verdict bad">' + (ans.typed.trim() ? 'Not quite' : 'The answer is') + '</div>' + spellingHtml(ans.typed, q.answer));
      }
      html += '</div>' +
        '<button type="button" class="btn primary big block" id="quizNext" data-action="quiz-next">' +
          (quiz.index + 1 < n ? 'Next' : 'See my score') + '<kbd class="kbd-hint">Enter</kbd></button>';
    }
    view.innerHTML = html;
    var focusEl = ans ? $('#quizNext') : $('#quizInput');
    if (focusEl) focusEl.focus({ preventScroll: true });
  }

  function renderQuizSetup(view) {
    var tags = L.allTags(state.cards);
    var tag = quizTagChoice();
    var type = quizTypeChoice();
    var count = countChoice('quizCount');
    var pool = quizPool(tag);
    var kinds = { sentence: 0, meaning: 0, paraphrase: 0 };
    pool.forEach(function (c) { kinds[L.buildQuizQuestion(c).type]++; });
    var gapCards = kinds.sentence + kinds.meaning;
    var info;
    if (!pool.length) info = '';
    else {
      info = !count
        ? 'The quiz will have ' + plural(pool.length, 'question') + ', one for every card. '
        : pool.length < count
          ? 'Only ' + plural(pool.length, 'card') + ' here, so the quiz will have ' + plural(pool.length, 'question') + '. '
          : count + ' cards picked at random from ' + pool.length + '. ';
      if (gapCards) {
        info += kinds.sentence === gapCards
          ? (kinds.paraphrase ? 'Every word and phrase card has a gap-fill sentence. ' : 'Every card has a gap-fill sentence. ')
          : kinds.sentence + ' of ' + plural(gapCards, kinds.paraphrase ? 'word and phrase card' : 'card') + ' have a sentence with the word in it. The others use the meaning as the clue. ';
      }
      if (kinds.paraphrase) info += plural(kinds.paraphrase, 'paraphrase card') + ': type any one paraphrase.';
    }
    var hist = state.quizHistory.slice(-5).reverse();
    view.innerHTML =
      '<div class="panel">' +
        '<h2>Quiz</h2>' +
        '<p class="muted">Gap-fill test from your own example sentences, for your Saturday test. Quizzes don\'t change your review boxes.</p>' +
        '<div class="field"><label for="quizTag">Tag</label>' +
          '<select id="quizTag">' +
            '<option value=""' + (tag === '' ? ' selected' : '') + '>All cards (' + quizPool('').length + ')</option>' +
            tags.map(function (t) {
              return '<option value="' + esc(t.tag) + '"' + (t.tag === tag ? ' selected' : '') + '>' + esc(t.tag) + ' (' + quizPool(t.tag).length + ')</option>';
            }).join('') +
          '</select></div>' +
        '<div class="field"><label for="quizType">Card type</label>' +
          '<select id="quizType">' + typeOptionsHtml(type, function (ty) { return quizPool(tag, ty).length; }) + '</select></div>' +
        '<div class="field"><label for="quizCount">Number of questions</label>' +
          '<select id="quizCount">' + countOptionsHtml(count, pool.length) + '</select></div>' +
        (pool.length
          ? '<p class="muted small">' + esc(info) + '</p>' +
            '<button type="button" class="btn primary big block" data-action="start-quiz">Start quiz</button>'
          : (state.cards.length ? emptyFilterHtml(tag, type, 'quiz') : '<p class="muted">You have no cards yet.</p>')) +
      '</div>' +
      (hist.length ? '<div class="panel"><h3>Recent scores</h3><ul class="result-list">' + hist.map(function (h) {
        return '<li><span><b>' + h.score + '/' + h.total + '</b> · ' + esc(L.filterLabel(h.tag, h.type)) + '</span><span class="muted small">' + esc(friendlyDate(h.date)) + '</span></li>';
      }).join('') + '</ul></div>' : '');
  }

  function startQuiz(questions, tag, type) {
    var t = tag === undefined ? quizTagChoice() : tag;
    var ty = type === undefined ? quizTypeChoice() : type;
    var count = countChoice('quizCount');
    var qs = questions || L.buildQuiz(state.cards, { tag: t, type: ty }, count);
    if (!qs.length) return;
    quiz = { questions: qs, index: 0, answers: [], checkedAt: 0, tag: t, type: ty, finished: false };
    renderQuiz();
  }

  function answerQuiz(typed) {
    var q = quiz.questions[quiz.index];
    quiz.answers[quiz.index] = { typed: typed, correct: L.checkQuizAnswer(q, typed) };
    quiz.checkedAt = Date.now();
    renderQuiz();
  }

  function nextQuiz() {
    if (!quiz || !quiz.answers[quiz.index]) return;
    if (Date.now() - quiz.checkedAt < 400) return;
    if (quiz.index + 1 < quiz.questions.length) {
      quiz.index++;
    } else {
      quiz.finished = true;
      quiz.date = today();
      var score = quiz.answers.filter(function (a) { return a.correct; }).length;
      var entry = { date: today(), tag: quiz.tag, score: score, total: quiz.questions.length };
      if (quiz.type) entry.type = quiz.type;
      state.quizHistory.push(entry);
      state.quizHistory = state.quizHistory.slice(-20);
      save();
    }
    renderQuiz();
  }

  function renderQuizScore(view) {
    var n = quiz.questions.length;
    var score = quiz.answers.filter(function (a) { return a.correct; }).length;
    var pct = Math.round((score / n) * 100);
    var msg = pct === 100 ? 'Perfect score!' : pct >= 80 ? 'Great work.' : pct >= 50 ? 'Good effort. Review the ones you missed.' : 'Keep practising. Review the ones you missed.';
    view.innerHTML =
      '<div class="panel">' +
        '<div class="hero-label" style="text-align:center">Your score' + (quiz.tag || quiz.type ? ' · ' + esc(L.filterLabel(quiz.tag, quiz.type)) : '') + '</div>' +
        '<div class="score-big">' + score + '/' + n + '</div>' +
        '<p style="text-align:center" class="muted">' + pct + '% · ' + msg + '</p>' +
        '<button type="button" class="btn block" id="copyResultBtn" data-action="copy-result">Copy result</button>' +
        '<textarea id="quizResultText" class="result-text" rows="6" readonly aria-label="Quiz result as text" hidden></textarea>' +
      '</div>' +
      '<div class="panel"><h3>Answers</h3><ul class="result-list">' +
        quiz.questions.map(function (q, i) {
          var a = quiz.answers[i];
          var clue = q.type === 'paraphrase'
            ? esc(q.phrase) + ' → <b>' + esc(q.answer) + '</b>'
            : q.type === 'sentence'
            ? esc(q.before) + '<b>' + esc(q.answer) + '</b>' + esc(q.after)
            : esc(q.meaning || q.clue) + ' → <b>' + esc(q.answer) + '</b>';
          return '<li><span class="mark ' + (a.correct ? 'good' : 'bad') + '">' + (a.correct ? '✓ Right' : '✗ Wrong') + '</span>' +
            '<span>' + clue + '</span>' +
            (a.correct ? '' : '<span class="muted small">You wrote: ' + (a.typed.trim() ? esc(a.typed) : '(nothing)') + '</span>') +
            '</li>';
        }).join('') +
      '</ul></div>' +
      '<div class="grade">' +
        '<button type="button" class="btn" data-action="retry-quiz">Same cards again</button>' +
        '<button type="button" class="btn primary" data-action="new-quiz">New quiz</button>' +
      '</div>';
  }

  // Copy text to the clipboard. Resolves true when it worked.
  function copyText(text) {
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      return ok;
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, fallback);
    }
    return Promise.resolve(fallback());
  }

  function copyQuizResult() {
    var text = L.formatQuizResult({ date: quiz.date || today(), tag: quiz.tag, type: quiz.type, questions: quiz.questions, answers: quiz.answers });
    var box = $('#quizResultText');
    copyText(text).then(function (ok) {
      if (ok) {
        toast('Result copied');
        var b = $('#copyResultBtn');
        if (b) {
          b.textContent = 'Copied ✓';
          setTimeout(function () { if (document.body.contains(b)) b.textContent = 'Copy result'; }, 2000);
        }
      } else if (box) {
        // Clipboard blocked: show the text so it can be copied by hand
        box.value = text;
        box.hidden = false;
        box.focus();
        box.select();
        toast('Could not copy automatically. Select the text below and copy it.');
      }
    });
  }

  $('#view-quiz').addEventListener('click', function (e) {
    var a = e.target.closest('[data-action]');
    if (!a) return;
    var action = a.dataset.action;
    if (action === 'copy-result') {
      copyQuizResult();
    } else if (action === 'quiz-all-types') {
      state.settings.quizType = ''; save(); renderQuiz();
    } else if (action === 'quiz-all-tags') {
      state.settings.quizTag = ''; save(); renderQuiz();
    } else if (action === 'start-quiz') {
      startQuiz();
    } else if (action === 'quit-quiz') {
      quiz = null; renderQuiz();
    } else if (action === 'quiz-skip') {
      answerQuiz('');
    } else if (action === 'quiz-next') {
      nextQuiz();
    } else if (action === 'retry-quiz') {
      var again = L.shuffle(quiz.questions.map(function (q) { return getCard(q.cardId); }).filter(Boolean)).map(L.buildQuizQuestion);
      startQuiz(again, quiz.tag, quiz.type);
    } else if (action === 'new-quiz') {
      quiz = null; renderQuiz();
    }
  });

  $('#view-quiz').addEventListener('change', function (e) {
    if (e.target.id === 'quizTag' || e.target.id === 'quizType' || e.target.id === 'quizCount') {
      if (e.target.id === 'quizTag') state.settings.quizTag = e.target.value;
      else if (e.target.id === 'quizType') state.settings.quizType = e.target.value;
      else state.settings.quizCount = Number(e.target.value);
      save();
      renderQuiz();
    }
  });

  $('#view-quiz').addEventListener('submit', function (e) {
    if (e.target.id !== 'quizForm') return;
    e.preventDefault();
    var typed = $('#quizInput').value;
    if (!typed.trim()) {
      toast('Type your answer, or tap "I don\'t know".');
      $('#quizInput').focus();
      return;
    }
    answerQuiz(typed);
  });

  /* ---------- Stats ---------- */

  function renderStats() {
    var t = today();
    var st = L.computeStats(state.cards, state.reviewDays, t);
    var max = Math.max.apply(null, [1, st.boxes[1], st.boxes[2], st.boxes[3], st.boxes[4], st.boxes[5]]);
    var level = { 1: 'new or forgotten', 2: 'learning', 3: 'getting there', 4: 'good', 5: 'known well' };
    var hist = state.quizHistory.slice(-10).reverse();
    $('#view-stats').innerHTML =
      '<div class="tiles">' +
        '<div class="tile"><b>' + st.total + '</b><span>Total cards</span></div>' +
        '<div class="tile"><b>' + st.boxes[5] + '</b><span>Known well (Box 5)</span></div>' +
        '<div class="tile"><b>' + st.streak + '</b><span>Day streak' + (st.streak && !st.reviewedToday ? ' · review today to keep it' : '') + '</span></div>' +
        '<div class="tile"><b>' + (st.accuracy == null ? '–' : st.accuracy + '%') + '</b><span>Accuracy</span></div>' +
      '</div>' +
      '<div class="panel">' +
        '<h3>Cards in each box</h3>' +
        '<ul class="box-chart">' + [1, 2, 3, 4, 5].map(function (b) {
          var n = st.boxes[b];
          var w = n ? Math.max(2, Math.round((n / max) * 100)) : 0;
          return '<li class="box-row" title="Box ' + b + ': ' + plural(n, 'card') + ', ' + level[b] + '">' +
            '<span class="lbl">Box ' + b + '<small>' + level[b] + '</small></span>' +
            '<span class="box-track"><span class="box-fill" style="display:block;width:' + w + '%"></span></span>' +
            '<span class="val">' + n + '</span>' +
          '</li>';
        }).join('') + '</ul>' +
        '<p class="muted small">Cards move up a box each time you get them right, and back to Box 1 when you press “Again”.</p>' +
      '</div>' +
      '<div class="panel">' +
        '<h3>Details</h3>' +
        '<p>Right answers: <b>' + st.correct + '</b> · Wrong answers: <b>' + st.wrong + '</b></p>' +
        '<p class="muted small">Accuracy counts the first answer for each card in a review session (repeats after “Again” are practice).</p>' +
        '<p>Reviewed today: <b>' + (st.reviewedToday ? 'yes' : 'not yet') + '</b></p>' +
        '<p id="typeCounts">Words: <b>' + st.types.word + '</b> · Paraphrases: <b>' + st.types.paraphrase + '</b> · Phrases: <b>' + st.types.phrase + '</b></p>' +
        '<p>Cards that need your own sentence: <b>' + st.noSentence + '</b></p>' +
      '</div>' +
      (hist.length ? '<div class="panel"><h3>Recent quiz scores</h3><ul class="result-list">' + hist.map(function (h) {
        return '<li><span><b>' + h.score + '/' + h.total + '</b> · ' + esc(L.filterLabel(h.tag, h.type)) + '</span><span class="muted small">' + esc(friendlyDate(h.date)) + '</span></li>';
      }).join('') + '</ul></div>' : '') +
      '<p class="app-version" id="appVersion">Version ' + APP_VERSION + '</p>';
  }

  /* ---------- Look up ---------- */

  // "Open in Cambridge" link for a word (opens in a new tab)
  function camLinkHtml(word, cls, text) {
    return '<a class="cam-link' + (cls ? ' ' + cls : '') + '" href="' + esc(L.cambridgeUrl(word)) + '" target="_blank" rel="noopener"' +
      ' aria-label="Open “' + esc(word) + '” in the Cambridge Dictionary (new tab)">' + (text || 'Cambridge ↗') + '</a>';
  }

  // { query, status: 'loading' | 'found' | 'notfound' | 'error', result, pick, addedId }
  var lookup = null;
  var lookupSeq = 0;

  /* Pronunciation. The dictionary's own recordings are tried first, but many of its sound
     files are missing (404), so the browser's built-in voice (text-to-speech) reads the word
     instead: ▶ UK = British voice, ▶ US = American voice. */
  var ACCENTS = { UK: 'en-GB', US: 'en-US' };
  var recordingsBroken = false; // after one failed recording, go straight to the built-in voice

  function canSpeak() {
    return !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
  }

  function speakWord(word, lang) {
    if (!canSpeak()) { toast('This browser can’t play sounds'); return; }
    var synth = window.speechSynthesis;
    var u = new window.SpeechSynthesisUtterance(word);
    u.lang = lang;
    u.rate = 0.9;
    var want = lang.toLowerCase();
    var voice = (synth.getVoices() || []).filter(function (v) {
      return String(v.lang || '').replace('_', '-').toLowerCase() === want;
    })[0];
    if (voice) u.voice = voice;
    synth.cancel();
    synth.speak(u);
  }

  // The ▶ buttons to show: UK and US (built-in voice), or whatever recordings exist when it can't speak.
  function soundButtons(r) {
    var labels = canSpeak() ? ['UK', 'US'] : r.audio.map(function (a) { return a.label; });
    return labels.filter(function (l, i) { return labels.indexOf(l) === i; });
  }

  function playSound(label) {
    var r = lookup && lookup.result;
    if (!r) return;
    var word = r.word || lookup.query;
    var lang = ACCENTS[label] || 'en-GB';
    var clip = r.audio.filter(function (a) { return a.label === label; })[0];
    var fallback = function () {
      if (canSpeak()) speakWord(word, lang);
      else toast('Could not play the sound');
    };
    if (!clip || recordingsBroken || typeof window.Audio !== 'function') return fallback();
    try {
      var p = new window.Audio(clip.url).play();
      if (p && p.catch) p.catch(function () { recordingsBroken = true; fallback(); });
    } catch (err) { recordingsBroken = true; fallback(); }
  }

  function doLookup(raw) {
    var q = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!q) { $('#lookupInput').focus(); return; }
    var seq = ++lookupSeq;
    lookup = { query: q, status: 'loading', result: null, pick: 0, addedId: null };
    renderLookup();
    if (typeof window.fetch !== 'function') { lookup.status = 'error'; return renderLookup(); }
    window.fetch(L.dictionaryUrl(q)).then(function (res) {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      if (seq !== lookupSeq) return; // a newer search has started
      var result = data && L.parseDictionary(data);
      lookup.status = result ? 'found' : 'notfound';
      lookup.result = result;
      if (currentView === 'lookup') renderLookup();
    }).catch(function () {
      if (seq !== lookupSeq) return;
      lookup.status = 'error';
      if (currentView === 'lookup') renderLookup();
    });
  }

  function lookupCardWord() {
    return (lookup.result && lookup.result.word) || lookup.query;
  }

  // "definition. e.g. example" for the meaning chosen on the page
  function lookupCardMeaning() {
    var m = lookup.result.meanings[lookup.pick] || lookup.result.meanings[0];
    return L.lookupMeaning(m);
  }

  function renderLookup() {
    var view = $('#view-lookup');
    var input = $('#lookupInput');
    var typing = input && document.activeElement === input;
    var current = input ? input.value : (lookup ? lookup.query : '');
    view.innerHTML =
      '<div class="panel">' +
        '<h2>Look up</h2>' +
        '<form class="lookup-form" id="lookupForm" role="search">' +
          '<input id="lookupInput" type="search" aria-label="English word to look up" placeholder="Type an English word" value="' + esc(current) + '"' +
            ' autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search">' +
          '<button type="submit" class="btn primary">Look up</button>' +
        '</form>' +
        '<p class="muted small">Definitions from the free Dictionary API (needs internet).</p>' +
      '</div>' +
      '<div id="lookupResult" aria-live="polite">' + lookupResultHtml() + '</div>';
    if (typing || !lookup) $('#lookupInput').focus({ preventScroll: true });
  }

  function lookupResultHtml() {
    if (!lookup) return '';
    var q = lookup.query;
    if (lookup.status === 'loading') return '<div class="panel"><p class="muted" id="lookupLoading">Looking up “' + esc(q) + '”…</p></div>';
    if (lookup.status === 'notfound' || lookup.status === 'error') {
      return '<div class="panel" id="lookupNotFound">' +
        '<p><b>' + (lookup.status === 'notfound' ? 'Word not found. Try Cambridge' : 'Couldn’t reach the dictionary. Check your internet, or try Cambridge') + '</b></p>' +
        '<p class="muted small">You searched for “' + esc(q) + '”.</p>' +
        camLinkHtml(q, 'inline', 'Open in Cambridge ↗') +
      '</div>';
    }
    var r = lookup.result;
    var word = lookupCardWord();
    var added = lookup.addedId && getCard(lookup.addedId);
    var dup = !added && L.findDuplicate(state.cards, word, null, 'word');
    var msg = '';
    if (added) {
      msg = '<div class="lookup-msg good" id="lookupMsg">Added “' + esc(added.word) + '” to your cards (tag: ' + esc(L.LOOKUP_TAG) + ').' +
        '<br><button type="button" class="btn small" data-action="lookup-edit" data-id="' + esc(added.id) + '">Edit the card (add your own sentence)</button></div>';
    } else if (dup) {
      msg = '<div class="lookup-msg warn" id="lookupMsg">“' + esc(dup.word) + '” is already in your cards' +
        (dup.tags.length ? ' (' + esc(dup.tags.join(', ')) + ')' : '') + ', so it can’t be added again.' +
        '<br><button type="button" class="btn small" data-action="lookup-edit" data-id="' + esc(dup.id) + '">Open my card</button></div>';
    }
    var canAdd = !added && !dup;
    return '<div class="panel" id="lookupFound">' +
      '<div class="lookup-head"><h3 class="lookup-word" id="lookupWord">' + esc(r.word || q) + '</h3>' +
        (r.phonetic ? '<span class="lookup-phonetic" id="lookupPhonetic">' + esc(r.phonetic) + '</span>' : '') + '</div>' +
      (soundButtons(r).length ? '<div class="lookup-audio">' + soundButtons(r).map(function (label) {
        return '<button type="button" class="btn small" data-action="lookup-audio" data-accent="' + esc(label) + '" aria-label="Play pronunciation (' + esc(label) + ')">▶ ' + esc(label) + '</button>';
      }).join('') + '</div>' : '') +
      '<ol class="lookup-meanings" id="lookupMeanings">' + r.meanings.map(function (m, i) {
        return '<li><label' + (canAdd ? '' : ' class="plain"') + '>' +
          (canAdd ? '<input type="radio" name="lookupPick" value="' + i + '"' + (i === lookup.pick ? ' checked' : '') + '>' : '') +
          (m.partOfSpeech ? '<span class="badge">' + esc(m.partOfSpeech) + '</span>' : '') +
          '<span>' + esc(m.definition) + '</span>' +
          (m.example ? '<span class="lookup-ex">e.g. ' + esc(m.example) + '</span>' : '') +
        '</label></li>';
      }).join('') + '</ol>' +
      (canAdd && r.meanings.length > 1 ? '<p class="muted small">Tap a meaning to choose it for your card.</p>' : '') +
      (canAdd ? '<p class="lookup-preview" id="lookupPreview">' + esc(word + ' | ' + lookupCardMeaning() + ' | ' + L.LOOKUP_TAG) + '</p>' : '') +
      '<div class="lookup-actions">' +
        '<button type="button" class="btn primary" data-action="lookup-add" id="lookupAdd"' + (canAdd ? '' : ' disabled') + '>' +
          (added ? 'Added ✓' : 'Add to my cards') + '</button>' +
        camLinkHtml(word, '', 'Open in Cambridge ↗') +
      '</div>' +
      msg +
    '</div>';
  }

  $('#view-lookup').addEventListener('submit', function (e) {
    if (e.target.id !== 'lookupForm') return;
    e.preventDefault();
    doLookup($('#lookupInput').value);
  });

  $('#view-lookup').addEventListener('change', function (e) {
    if (e.target.name !== 'lookupPick' || !lookup || !lookup.result) return;
    lookup.pick = Number(e.target.value);
    var p = $('#lookupPreview');
    if (p) p.textContent = lookupCardWord() + ' | ' + lookupCardMeaning() + ' | ' + L.LOOKUP_TAG;
  });

  $('#view-lookup').addEventListener('click', function (e) {
    var a = e.target.closest('[data-action]');
    if (!a || !lookup) return;
    var action = a.dataset.action;
    if (action === 'lookup-audio') {
      playSound(a.dataset.accent);
    } else if (action === 'lookup-add') {
      if (!lookup.result) return;
      var word = lookupCardWord();
      if (L.findDuplicate(state.cards, word, null, 'word')) return renderLookup();
      var card = L.makeCard({ type: 'word', word: word, meaning: lookupCardMeaning(), tags: [L.LOOKUP_TAG] }, today());
      putCard(card);
      save();
      lookup.addedId = card.id;
      toast('Card added: ' + card.word);
      renderLookup();
    } else if (action === 'lookup-edit') {
      var c = getCard(a.dataset.id);
      if (c) openCardForm(c);
    }
  });

  /* ---------- Dialog close buttons ---------- */

  $$('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { b.closest('dialog').close(); });
  });
  // Tap on the dark backdrop closes a dialog.
  $$('dialog').forEach(function (d) {
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
  });

  /* ---------- Keyboard ---------- */

  document.addEventListener('keydown', function (e) {
    if (document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && selected && currentView === 'cards') { stopSelecting(); return; }
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;

    if (currentView === 'review' && session) {
      if (session.checked) {
        if (e.key === 'Enter') { e.preventDefault(); nextAfterCheck(); }
        return;
      }
      if (!L.sessionCurrent(session.s)) return;
      if (e.key === 's' || e.key === 'S') { e.preventDefault(); skipCard(); return; }
      if (session.mode !== 'normal') return;
      if (e.key === ' ' || e.key === 'Spacebar' || (e.key === 'Enter' && !session.flipped)) {
        e.preventDefault();
        flip();
      } else if (session.flipped && (e.key === '1' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        grade(false);
      } else if (session.flipped && (e.key === '2' || e.key === 'ArrowRight')) {
        e.preventDefault();
        grade(true);
      }
    } else if (currentView === 'quiz' && quiz && !quiz.finished && quiz.answers[quiz.index] && e.key === 'Enter') {
      e.preventDefault();
      nextQuiz();
    }
  });

  /* ---------- New day while the app is open ---------- */

  var lastDay = today();
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    if (today() !== lastDay) {
      lastDay = today();
      if (!session && !quiz) render();
    }
  });

  /* ---------- Offline support when served over http(s) ---------- */

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline cache is optional */ });
    });
  }

  render();
})();
