// Unit tests for js/logic.js. Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

const TODAY = '2026-12-22';

function card(overrides) {
  return Object.assign(L.makeCard({ word: 'reliable', meaning: 'can be trusted to work well' }, TODAY), overrides);
}

/* ---------- Dates ---------- */

test('addDays crosses month and year ends, and leap days', () => {
  assert.equal(L.addDays('2026-12-22', 14), '2027-01-05');
  assert.equal(L.addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(L.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(L.addDays('2026-03-01', -1), '2026-02-28');
});

test('addDays is not thrown off by daylight-saving changes', () => {
  // Every day of a year, one step at a time, must match a direct jump.
  let d = '2026-01-01';
  for (let i = 1; i <= 365; i++) {
    d = L.addDays(d, 1);
    assert.equal(L.daysBetween('2026-01-01', d), i);
  }
  assert.equal(d, '2027-01-01');
});

/* ---------- Leitner boxes ---------- */

test('intervals are 1, 2, 4, 7, 14 days for boxes 1 to 5', () => {
  assert.deepEqual(L.INTERVALS, { 1: 1, 2: 2, 3: 4, 4: 7, 5: 14 });
});

test('a new card starts in box 1 and is due today', () => {
  const c = card();
  assert.equal(c.box, 1);
  assert.equal(c.nextReview, TODAY);
  assert.equal(c.createdAt, TODAY);
  assert.equal(L.isDue(c, TODAY), true);
});

test('"Got it" moves the card up one box and schedules by the new box', () => {
  const expected = [
    [1, 2, '2026-12-24'],  // box 2: 2 days
    [2, 3, '2026-12-26'],  // box 3: 4 days
    [3, 4, '2026-12-29'],  // box 4: 7 days
    [4, 5, '2027-01-05'],  // box 5: 14 days
    [5, 5, '2027-01-05']   // stays in box 5: 14 days
  ];
  for (const [from, to, next] of expected) {
    const c = L.applyGrade(card({ box: from }), true, TODAY);
    assert.equal(c.box, to, `box ${from} -> ${to}`);
    assert.equal(c.nextReview, next, `box ${from} next review`);
    assert.equal(c.timesCorrect, 1);
    assert.equal(c.timesWrong, 0);
    assert.equal(c.lastReviewed, TODAY);
  }
});

test('"Again" sends the card back to box 1, due tomorrow', () => {
  for (const from of [1, 2, 3, 4, 5]) {
    const c = L.applyGrade(card({ box: from }), false, TODAY);
    assert.equal(c.box, 1);
    assert.equal(c.nextReview, '2026-12-23');
    assert.equal(c.timesWrong, 1);
    assert.equal(c.timesCorrect, 0);
  }
});

test('the end-of-session repeat is practice only: box and date do not change', () => {
  const again = L.applyGrade(card({ box: 3 }), false, TODAY);
  const repeatRight = L.applyGrade(again, true, TODAY, { repeat: true });
  assert.equal(repeatRight.box, 1);
  assert.equal(repeatRight.nextReview, '2026-12-23');
  assert.equal(repeatRight.timesCorrect, 0);
  assert.equal(repeatRight.timesWrong, 1);
  const repeatWrong = L.applyGrade(again, false, TODAY, { repeat: true });
  assert.equal(repeatWrong.box, 1);
  assert.equal(repeatWrong.timesWrong, 1);
});

test('applyGrade does not change the card it was given', () => {
  const c = card({ box: 2, tags: ['week 1'] });
  const copy = JSON.parse(JSON.stringify(c));
  L.applyGrade(c, true, TODAY);
  assert.deepEqual(c, copy);
});

test('a card is due on and after its review date, not before', () => {
  const c = card({ nextReview: '2026-12-24' });
  assert.equal(L.isDue(c, '2026-12-23'), false);
  assert.equal(L.isDue(c, '2026-12-24'), true);
  assert.equal(L.isDue(c, '2027-01-10'), true);
});

test('following one card through two weeks of reviews', () => {
  let c = card();
  let day = TODAY;
  const log = [];
  // Review it every time it comes due, always "Got it".
  for (let i = 0; i < 5; i++) {
    assert.equal(L.isDue(c, day), true);
    c = L.applyGrade(c, true, day);
    log.push([day, c.box, c.nextReview]);
    day = c.nextReview;
  }
  assert.deepEqual(log, [
    ['2026-12-22', 2, '2026-12-24'],
    ['2026-12-24', 3, '2026-12-28'],
    ['2026-12-28', 4, '2027-01-04'],
    ['2027-01-04', 5, '2027-01-18'],
    ['2027-01-18', 5, '2027-02-01']
  ]);
});

test('dueCards and nextDueDate', () => {
  const cards = [
    card({ id: 'a', nextReview: '2026-12-20' }),
    card({ id: 'b', nextReview: TODAY }),
    card({ id: 'c', nextReview: '2026-12-25' }),
    card({ id: 'd', nextReview: '2026-12-23' })
  ];
  assert.deepEqual(L.dueCards(cards, TODAY).map(c => c.id), ['a', 'b']);
  // Only one tag: due cards with that tag (any capitals)
  cards[0].tags = ['week 2']; cards[1].tags = ['week 1']; cards[2].tags = ['week 2'];
  assert.deepEqual(L.dueCards(cards, TODAY, 'Week 2').map(c => c.id), ['a']);
  assert.deepEqual(L.dueCards(cards, TODAY, 'week 3').map(c => c.id), []);
  assert.deepEqual(L.dueCards(cards, TODAY, '').map(c => c.id), ['a', 'b']);
  assert.equal(L.nextDueDate(cards, TODAY), '2026-12-23');
});

/* ---------- Review session ---------- */

test('"Again" puts the card at the end of today\'s session', () => {
  const s = L.createSession(['a', 'b', 'c']);
  assert.equal(L.sessionCurrent(s).id, 'a');
  L.sessionAnswer(s, false);            // a: Again
  L.sessionAnswer(s, true);             // b: Got it
  L.sessionAnswer(s, true);             // c: Got it
  const repeat = L.sessionCurrent(s);
  assert.deepEqual(repeat, { id: 'a', repeat: true });
  L.sessionAnswer(s, false);            // a again: Again (comes back once more)
  assert.deepEqual(L.sessionCurrent(s), { id: 'a', repeat: true });
  L.sessionAnswer(s, true);
  assert.equal(L.sessionCurrent(s), null);
  assert.equal(L.sessionRemaining(s), 0);
  assert.deepEqual(s.firstTry, { gotIt: 2, again: 1 });
});

/* ---------- Words, tags, duplicates ---------- */

test('parseWordField splits off the partner word', () => {
  assert.deepEqual(L.parseWordField('vulnerable (to)'), { word: 'vulnerable', partner: 'to' });
  assert.deepEqual(L.parseWordField('  adapt   (to) '), { word: 'adapt', partner: 'to' });
  assert.deepEqual(L.parseWordField('rapidly'), { word: 'rapidly', partner: '' });
  assert.equal(L.formatWord({ word: 'vulnerable', partner: 'to' }), 'vulnerable (to)');
  assert.equal(L.formatWord({ word: 'rich', partner: '' }), 'rich');
});

test('parseTags trims, drops empties and repeats', () => {
  assert.deepEqual(L.parseTags(' week 1, reading,, Week 1 ,writing '), ['week 1', 'reading', 'writing']);
  assert.deepEqual(L.parseTags(''), []);
});

test('findDuplicate ignores case and spaces, and the card being edited', () => {
  const cards = [card({ id: 'x', word: 'Reliable' })];
  assert.equal(L.findDuplicate(cards, '  reliable ').id, 'x');
  assert.equal(L.findDuplicate(cards, 'reliable', 'x'), null);
  assert.equal(L.findDuplicate(cards, 'reliably'), null);
});

test('allTags counts cards per tag', () => {
  const cards = [card({ tags: ['week 1', 'reading'] }), card({ tags: ['Week 1'] }), card({ tags: ['week 10'] })];
  assert.deepEqual(L.allTags(cards), [
    { tag: 'reading', count: 1 },
    { tag: 'week 1', count: 2 },
    { tag: 'week 10', count: 1 }
  ]);
});

/* ---------- Seed data and bulk import ---------- */

test('seed data: 20 cards, tag "week 1", empty sentences, partners parsed', () => {
  const seed = L.buildSeedCards(TODAY);
  assert.equal(seed.length, 20);
  for (const c of seed) {
    assert.deepEqual(c.tags, ['week 1']);
    assert.equal(c.example, '');
    assert.equal(c.box, 1);
    assert.equal(c.nextReview, TODAY);
  }
  const byWord = Object.fromEntries(seed.map(c => [c.word, c]));
  assert.equal(byWord.vulnerable.partner, 'to');
  assert.equal(byWord.entitled.partner, 'to');
  assert.equal(byWord.adapt.partner, 'to');
  assert.equal(byWord.rapidly.partner, '');
  assert.equal(byWord.alongside.meaning, 'together with; at the same time as');
  assert.equal(new Set(seed.map(c => c.id)).size, 20, 'ids are unique');
});

test('bulk import: new cards, tags box, bad lines reported', () => {
  const text = [
    'resilient | able to recover quickly',
    '',
    'cope (with) | deal with something difficult',
    'no separator here',
    ' | no word',
    'word only |'
  ].join('\n');
  const r = L.parseBulk(text, [], ['week 2'], TODAY);
  assert.deepEqual(r.cards.map(c => L.formatWord(c)), ['resilient', 'cope (with)']);
  assert.deepEqual(r.cards[1].tags, ['week 2']);
  assert.deepEqual(r.errors.map(e => e.line), [4, 5, 6]);
  assert.deepEqual([r.updates.length, r.unchanged.length, r.repeats.length], [0, 0, 0]);
});

test('bulk import: optional third column is the tag', () => {
  const text = [
    'rapidly | very quickly | week 1',
    'scarce | not enough | week 2, reading',
    'abundant | more than enough |',          // empty tag column: no tag
    'either | one or the other | of two | week 3' // more columns: last = tag
  ].join('\n');
  const r = L.parseBulk(text, [], [], TODAY);
  assert.deepEqual(r.cards.map(c => [c.word, c.meaning, c.tags]), [
    ['rapidly', 'very quickly', ['week 1']],
    ['scarce', 'not enough', ['week 2', 'reading']],
    ['abundant', 'more than enough', []],
    ['either', 'one or the other | of two', ['week 3']]
  ]);
  // The tags box adds to each line's own tag
  const withBox = L.parseBulk('rapidly | very quickly | week 1', [], ['exam'], TODAY);
  assert.deepEqual(withBox.cards[0].tags, ['week 1', 'exam']);
});

test('bulk import: an existing word is updated, not duplicated', () => {
  const old = card({
    id: 'r1', word: 'Rapidly', meaning: 'fast', tags: ['week 3', 'reading'],
    box: 4, nextReview: '2026-12-29', timesCorrect: 5, timesWrong: 1,
    example: 'Prices rose rapidly.', khmer: 'យ៉ាងលឿន', partner: ''
  });
  const before = JSON.parse(JSON.stringify(old));
  const r = L.parseBulk('rapidly | very quickly | week 1', [old], [], TODAY);
  assert.equal(r.cards.length, 0, 'no duplicate card');
  assert.equal(r.updates.length, 1);
  const u = r.updates[0];
  assert.deepEqual(u.changes, ['meaning', 'tags']);
  assert.equal(u.card.id, 'r1');
  assert.equal(u.card.word, 'Rapidly', 'word spelling kept');
  assert.equal(u.card.meaning, 'very quickly');
  assert.deepEqual(u.card.tags, ['week 1']);
  // Progress and my own writing are kept
  for (const k of ['box', 'nextReview', 'timesCorrect', 'timesWrong', 'example', 'khmer', 'createdAt']) {
    assert.deepEqual(u.card[k], old[k], k);
  }
  assert.deepEqual(old, before, 'existing card not changed in place');
});

test('bulk import: update keeps tags when none given, sets partner when given', () => {
  const old = card({ word: 'adapt', partner: '', meaning: 'change', tags: ['week 1'] });
  const noTag = L.parseBulk('adapt (to) | change to fit a new situation', [old], [], TODAY).updates[0];
  assert.deepEqual(noTag.changes, ['meaning', 'partner']);
  assert.deepEqual(noTag.card.tags, ['week 1']);
  assert.equal(noTag.card.partner, 'to');
  // No partner on the line: the card keeps its partner
  const withPartner = card({ word: 'vulnerable', partner: 'to', meaning: 'weak', tags: [] });
  assert.equal(L.parseBulk('vulnerable | easily hurt', [withPartner], [], TODAY).updates[0].card.partner, 'to');
});

test('bulk import: a word that already matches is reported as up to date', () => {
  const old = card({ word: 'wealthy', meaning: 'rich', tags: ['Week 1'] });
  const r = L.parseBulk('wealthy | rich | week 1\nWEALTHY | rich', [old], [], TODAY);
  assert.equal(r.updates.length, 0);
  assert.deepEqual(r.unchanged.map(u => u.word), ['wealthy']);
});

test('bulk import: the same word twice in one paste uses the last line', () => {
  const old = card({ word: 'humble', meaning: 'simple' });
  const r = L.parseBulk([
    'resilient | first | week 1',
    'humble | not proud | week 1',
    'resilient | able to recover quickly | week 2',
    'humble | modest; not proud'
  ].join('\n'), [old], [], TODAY);
  assert.equal(r.cards.length, 1);
  assert.equal(r.cards[0].meaning, 'able to recover quickly');
  assert.deepEqual(r.cards[0].tags, ['week 2']);
  assert.equal(r.updates[0].card.meaning, 'modest; not proud');
  assert.deepEqual(r.repeats.map(x => [x.word, x.line, x.usedLine]), [['resilient', 1, 3], ['humble', 2, 4]]);
});

/* ---------- Spelling ---------- */

test('checkSpelling: exact match, ignoring case and outer spaces', () => {
  assert.equal(L.checkSpelling('Vulnerable', 'vulnerable'), true);
  assert.equal(L.checkSpelling('  vulnerable ', 'vulnerable'), true);
  assert.equal(L.checkSpelling('vulnerible', 'vulnerable'), false);
  assert.equal(L.checkSpelling('', 'vulnerable'), false);
  assert.equal(L.checkSpelling('organize', 'organise'), false);
});

function show(parts) {
  // Capital = right letter; [x>y] = typed x for y; +x = extra; -y = missing
  return parts.map(p => p.type === 'ok' ? p.ch
    : p.type === 'wrong' ? `[${p.ch}>${p.expected}]`
    : p.type === 'extra' ? `+${p.ch}` : `-${p.expected}`).join('');
}

test('diffSpelling marks wrong, extra and missing letters', () => {
  assert.equal(show(L.diffSpelling('vulnerible', 'vulnerable')), 'vulner[i>a]ble');
  assert.equal(show(L.diffSpelling('recrutment', 'recruitment')), 'recru-itment');
  assert.equal(show(L.diffSpelling('rapidlly', 'rapidly')), 'rapid+lly');
  assert.equal(show(L.diffSpelling('Wealthy', 'wealthy')), 'Wealthy');
  assert.equal(show(L.diffSpelling('', 'rich')), '-r-i-c-h');
});

test('diffSpelling: every typed letter and every correct letter is accounted for', () => {
  const pairs = [['acommodation', 'accommodation'], ['seperate', 'separate'], ['xyz', 'humble'], ['humbleee', 'humble']];
  for (const [typed, correct] of pairs) {
    const parts = L.diffSpelling(typed, correct);
    const typedBack = parts.filter(p => p.type !== 'missing').map(p => p.ch).join('');
    const correctBack = parts.filter(p => p.type !== 'extra').map(p => p.type === 'ok' ? p.ch : p.expected).join('');
    assert.equal(typedBack, typed);
    assert.equal(correctBack.toLowerCase(), correct);
  }
});

/* ---------- Quiz ---------- */

test('gap-fill replaces the word in my sentence with a blank', () => {
  const q = L.buildQuizQuestion(card({ word: 'vulnerable', example: 'Old people are Vulnerable to the cold.' }));
  assert.equal(q.type, 'sentence');
  assert.equal(q.before + '____' + q.after, 'Old people are ____ to the cold.');
  assert.equal(q.answer, 'Vulnerable');
  assert.equal(q.inflected, false);
});

test('gap-fill finds other forms of the word', () => {
  const cases = [
    ['organise', 'We organised a trip.', 'organised'],
    ['adapt', 'She adapted quickly.', 'adapted'],
    ['variety', 'There are many varieties of rice.', 'varieties'],
    ['category', 'Sort them into categories.', 'categories']
  ];
  for (const [word, example, answer] of cases) {
    const q = L.buildQuizQuestion(card({ word, example }));
    assert.equal(q.type, 'sentence', word);
    assert.equal(q.answer, answer);
    assert.equal(q.inflected, true);
  }
});

test('gap-fill does not match the word inside another word', () => {
  const q = L.buildQuizQuestion(card({ word: 'humble', example: 'He was not unhumble at all, he was humble.' }));
  assert.equal(q.before, 'He was not unhumble at all, he was ');
});

test('without a sentence (or the word is not in it) the meaning is the clue', () => {
  const none = L.buildQuizQuestion(card({ word: 'wealthy', meaning: 'rich', example: '' }));
  assert.deepEqual([none.type, none.clue, none.answer], ['meaning', 'rich', 'wealthy']);
  const missing = L.buildQuizQuestion(card({ word: 'wealthy', meaning: 'rich', example: 'They are very rich.' }));
  assert.equal(missing.type, 'meaning');
});

test('maskWord hides the word and its forms in an "e.g." example', () => {
  assert.equal(
    L.maskWord('a lot. e.g. Smartphone use rose considerably between 2016 and 2026.', 'considerably'),
    'a lot. e.g. Smartphone use rose ____ between 2016 and 2026.');
  const cases = [
    ['adapt', 'e.g. She adapts / adapted / is adapting / Adapt!', 'e.g. She ____ / ____ / is ____ / ____!'],
    ['box', 'e.g. two boxes', 'e.g. two ____'],
    ['rapid', 'e.g. it grew rapidly', 'e.g. it grew ____'],
    ['organise', 'e.g. we organised it; organising is hard; she organises', 'e.g. we ____ it; ____ is hard; she ____'],
    ['variety', 'e.g. many varieties of rice', 'e.g. many ____ of rice'],
    ['easy', 'e.g. she won easily; it was easier', 'e.g. she won ____; it was easier'],
    ['humble', 'e.g. he spoke humbly', 'e.g. he spoke ____'],
    ['stop', 'e.g. it stopped, stopping now', 'e.g. it ____, ____ now'],
    ['look after', 'e.g. I looked after my sister', 'e.g. I ____ my sister'],
    // Found in a real 300-word list:
    ['interest rate', 'e.g. Higher interest rates can hurt stock prices.', 'e.g. Higher ____ can hurt stock prices.'],
    ['role model', 'e.g. Parents are role models for their children.', 'e.g. Parents are ____ for their children.'],
    ['natural resources', 'e.g. Water is a precious natural resource.', 'e.g. Water is a precious ____.'],
    ['the lowest point', 'e.g. Sales reached their lowest point in 2015.', 'e.g. Sales reached their ____ in 2015.'],
    ['oversleep', 'e.g. I overslept and missed my first class.', 'e.g. I ____ and missed my first class.'],
    ['loss', 'e.g. A stop-loss limits your loss.', 'e.g. A stop-____ limits your ____.']
  ];
  for (const [word, text, expected] of cases) assert.equal(L.maskWord(text, word), expected, word);
});

test('maskWord leaves other words alone', () => {
  // "adapt" inside "adaptation" or "unadapted", "humble" inside "humbleness": different words, not hidden
  assert.equal(L.maskWord('e.g. adaptation, unadapted, humbleness', 'adapt'), 'e.g. adaptation, unadapted, humbleness');
  assert.equal(L.maskWord('', 'adapt'), '');
  assert.equal(L.maskWord('very quickly', ''), 'very quickly');
});

test('quiz clues hide the answer word; the full meaning is kept for the results', () => {
  const c = card({ word: 'considerably', meaning: 'a lot. e.g. Smartphone use rose considerably between 2016 and 2026.' });
  const q = L.buildQuizQuestion(c);
  assert.equal(q.type, 'meaning');
  assert.equal(q.clue, 'a lot. e.g. Smartphone use rose ____ between 2016 and 2026.');
  assert.equal(q.meaning, c.meaning);
  assert.equal(q.answer, 'considerably');
  // Gap-fill questions show the meaning as a hint: hidden there too
  const g = L.buildQuizQuestion(card({ word: 'rapidly', meaning: 'very quickly, e.g. prices rose rapidly', example: 'It grew rapidly.' }));
  assert.equal(g.type, 'sentence');
  assert.equal(g.hint, 'very quickly, e.g. prices rose ____');
});

test('formatQuizResult: plain text to copy', () => {
  const questions = [
    { answer: 'considerably' }, { answer: 'recruitment' }, { answer: 'rapidly' }
  ];
  const answers = [{ typed: '  ', correct: false }, { typed: 'frecruite', correct: false }, { typed: 'Rapidly', correct: true }];
  assert.equal(L.formatQuizResult({ date: '2026-12-24', tag: 'week 1', questions, answers }),
    'Quiz 24 Dec 2026 | week 1 | Score 1/3\n' +
    'considerably - wrote: (nothing)\n' +
    'recruitment - wrote: frecruite\n' +
    'rapidly - correct');
  assert.match(L.formatQuizResult({ date: '2027-09-05', tag: '', questions: [], answers: [] }), /^Quiz 5 Sep 2027 \| All cards \| Score 0\/0$/);
});

test('buildQuiz picks N random cards from a tag, without repeats', () => {
  const cards = L.buildSeedCards(TODAY);
  cards.push(card({ word: 'other', tags: ['reading'] }));
  const quiz = L.buildQuiz(cards, 'week 1', 10);
  assert.equal(quiz.length, 10);
  assert.equal(new Set(quiz.map(q => q.cardId)).size, 10);
  const week1 = new Set(cards.filter(c => L.hasTag(c, 'week 1')).map(c => c.id));
  assert.ok(quiz.every(q => week1.has(q.cardId)));
  assert.equal(L.buildQuiz(cards, 'reading', 5).length, 1, 'fewer cards than asked: uses what there is');
  assert.equal(L.buildQuiz(cards, '', 5).length, 5, 'empty tag = all cards');
});

/* ---------- Stats ---------- */

test('streak counts days in a row with a review', () => {
  assert.equal(L.computeStreak([], TODAY), 0);
  assert.equal(L.computeStreak(['2026-12-20', '2026-12-21', '2026-12-22'], TODAY), 3);
  // Not reviewed yet today: yesterday's streak still counts until the day ends.
  assert.equal(L.computeStreak(['2026-12-20', '2026-12-21'], TODAY), 2);
  // A missed day breaks it.
  assert.equal(L.computeStreak(['2026-12-18', '2026-12-19', '2026-12-21', '2026-12-22'], TODAY), 2);
  assert.equal(L.computeStreak(['2026-12-19', '2026-12-20'], TODAY), 0);
  // Across the new year.
  assert.equal(L.computeStreak(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01'), 3);
});

test('computeStats: totals, due, boxes, accuracy', () => {
  const cards = [
    card({ box: 1, nextReview: TODAY, timesCorrect: 3, timesWrong: 1 }),
    card({ box: 1, nextReview: '2026-12-21', example: 'x' }),
    card({ box: 3, nextReview: '2026-12-26', timesCorrect: 2, timesWrong: 2, example: 'y' }),
    card({ box: 5, nextReview: '2027-01-02', timesCorrect: 1 })
  ];
  const s = L.computeStats(cards, ['2026-12-22'], TODAY);
  assert.equal(s.total, 4);
  assert.equal(s.due, 2);
  assert.deepEqual(s.boxes, { 1: 2, 2: 0, 3: 1, 4: 0, 5: 1 });
  assert.equal(s.accuracy, 67); // 6 right out of 9
  assert.equal(s.streak, 1);
  assert.equal(s.reviewedToday, true);
  assert.equal(s.noSentence, 2);
  assert.equal(L.computeStats([], [], TODAY).accuracy, null);
});

/* ---------- Backup files ---------- */

test('backup export and import give back the same cards', () => {
  const state = L.emptyState();
  state.cards = L.buildSeedCards(TODAY);
  state.cards[0] = L.applyGrade(state.cards[0], true, TODAY);
  state.cards[1].khmer = 'ងាយរងគ្រោះ';
  state.reviewDays = ['2026-12-21', TODAY];
  const back = L.readBackup(L.makeBackup(state), TODAY);
  assert.deepEqual(back.cards, state.cards);
  assert.deepEqual(back.reviewDays, state.reviewDays);
  assert.equal(back.skipped, 0);
});

test('backup import rejects bad files and repairs broken cards', () => {
  assert.throws(() => L.readBackup('not json', TODAY), /not valid JSON/);
  assert.throws(() => L.readBackup('{"hello": 1}', TODAY), /No cards/);
  const r = L.readBackup(JSON.stringify([
    { word: 'humble', meaning: 'simple', box: 9, nextReview: 'soon', timesCorrect: -3 },
    { word: '', meaning: 'no word' },
    'junk'
  ]), TODAY);
  assert.equal(r.cards.length, 1);
  assert.equal(r.skipped, 2);
  assert.equal(r.cards[0].box, 1);
  assert.equal(r.cards[0].nextReview, TODAY);
  assert.equal(r.cards[0].timesCorrect, 0);
});

test('removeCards deletes several cards and keeps the rest in order', () => {
  const cards = ['a', 'b', 'c', 'd'].map(id => card({ id }));
  assert.deepEqual(L.removeCards(cards, ['b', 'd', 'zzz']).map(c => c.id), ['a', 'c']);
  assert.equal(L.removeCards(cards, []).length, 4);
  assert.equal(cards.length, 4, 'original list unchanged');
});

test('mergeCards adds only cards I do not have yet', () => {
  const mine = [card({ id: 'a', word: 'humble' })];
  const incoming = [card({ id: 'a', word: 'humble' }), card({ id: 'b', word: 'HUMBLE' }), card({ id: 'c', word: 'hardy' })];
  const r = L.mergeCards(mine, incoming);
  assert.deepEqual(r.cards.map(c => c.id), ['a', 'c']);
  assert.equal(r.added, 1);
  assert.equal(r.skipped, 2);
  assert.deepEqual(L.mergeDays(['2026-12-21'], ['2026-12-20', '2026-12-21', 'bad']), ['2026-12-20', '2026-12-21']);
});

test('sessionSkip moves on without counting an answer or adding a repeat', () => {
  const s = L.createSession(['a', 'b', 'c']);
  L.sessionSkip(s);
  assert.equal(L.sessionCurrent(s).id, 'b');
  assert.equal(L.sessionRemaining(s), 2);
  assert.deepEqual(s.firstTry, { gotIt: 0, again: 0 });
  assert.equal(s.queue.length, 3);
});

test('the "ask for a sentence" setting is off unless saved as on', () => {
  assert.equal(L.normalizeState({ cards: [] }).settings.askSentence, false);
  assert.equal(L.normalizeState({ cards: [], settings: {} }).settings.askSentence, false);
  assert.equal(L.normalizeState({ cards: [], settings: { askSentence: 'yes' } }).settings.askSentence, false);
  assert.equal(L.normalizeState({ cards: [], settings: { askSentence: true } }).settings.askSentence, true);
});
