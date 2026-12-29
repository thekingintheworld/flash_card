// End-to-end test in a real browser (headless Microsoft Edge or Google Chrome).
// Run: node tests/browser.test.mjs   (add --screenshots to save phone-size screenshots)
// Uses a throwaway browser profile inside this project folder and deletes it afterwards.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../scripts/serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = path.join(ROOT, '.test-browser');
const SHOTS = path.join(ROOT, '.test-screenshots');
const wantShots = process.argv.includes('--screenshots');

const BROWSERS = [
  process.env.BROWSER,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);

const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) { passed++; console.log('  ok   ' + name); }
  else { failures.push(name); console.log('  FAIL ' + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : '')); }
}

/* ---------- Minimal Chrome DevTools Protocol client ---------- */
class Page {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.errors.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
      } else if (msg.method === 'Page.javascriptDialogOpening') {
        this.send('Page.handleJavaScriptDialog', { accept: true });  // say OK to confirm()
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('In page: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async waitFor(expr, ms = 4000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await this.eval(`return !!(${expr})`)) return true;
      await sleep(50);
    }
    return false;
  }
  async load(url) {
    await this.send('Page.navigate', { url });
    await sleep(200);
    await this.waitFor(`document.readyState === 'complete' && document.querySelector('#view-review .panel')`, 8000);
  }
  async reload() {
    await this.send('Page.reload', { ignoreCache: true });
    await sleep(300);
    await this.waitFor(`document.readyState === 'complete' && document.querySelector('#view-review .panel')`, 8000);
  }
  async shot(name) {
    if (!wantShots) return;
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(data, 'base64'));
  }
}

// Helpers that run inside the page
const PAGE_HELPERS = `
  window.t = {
    $: s => document.querySelector(s),
    click(s) { const el = document.querySelector(s); if (!el) throw new Error('No element: ' + s); el.click(); },
    type(s, v) { const el = document.querySelector(s); if (!el) throw new Error('No element: ' + s); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); },
    submit(s) { document.querySelector(s).requestSubmit(); },
    key(k) { document.body.focus(); document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); },
    data() { return JSON.parse(localStorage.getItem('ielts-flashcards-v1')); },
    card(word) { return this.data().cards.find(c => c.word === word); },
    today() { return FlashLogic.todayStr(); },
    plus(n) { return FlashLogic.addDays(FlashLogic.todayStr(), n); },
    text(s) { const el = document.querySelector(s); return el ? el.textContent.trim() : null; },
    wait: ms => new Promise(r => setTimeout(r, ms)),
    // Close a review completely (the first "End" may show the result screen)
    endReview() { for (let i = 0; i < 3; i++) { const b = document.querySelector('#view-review [data-action="end-review"]'); if (!b) return; b.click(); } }
  };
`;

async function launch() {
  const exe = BROWSERS.find(p => fs.existsSync(p));
  if (!exe) throw new Error('No Edge or Chrome found. Set BROWSER=path/to/browser.');
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(path.join(WORK, 'tmp'), { recursive: true });
  const profile = path.join(WORK, 'profile');
  const env = { ...process.env, TEMP: path.join(WORK, 'tmp'), TMP: path.join(WORK, 'tmp'), TMPDIR: path.join(WORK, 'tmp') };
  const proc = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-crash-reporter', '--disable-breakpad', `--crash-dumps-dir=${path.join(WORK, 'tmp')}`,
    '--disable-features=msEdgeSidebarV2,EdgeCollections', 'about:blank'
  ], { env, stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port = null;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    if (fs.existsSync(portFile)) port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
  }
  if (!port) throw new Error('Browser did not start');
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find(t => t.type === 'page');
    if (!target) await sleep(100);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const page = new Page(ws);
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_HELPERS });
  // Phone-sized screen (iPhone 12-ish)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  return { proc, page, exe };
}

async function run() {
  const server = await startServer(0);
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  if (wantShots) fs.mkdirSync(SHOTS, { recursive: true });
  const { proc, page, exe } = await launch();
  console.log('Browser: ' + exe);
  // Review only these words: they get the tag "only" and the Review tab shows that tag.
  // extra: code run on each of those cards (as c). words = [] shows all tags; null just clears the tag.
  const reviewOnly = async (words, extra = '') => {
    await page.eval(`const d = t.data(); const w = ${JSON.stringify(words || [])};
      d.cards.forEach(c => { c.tags = c.tags.filter(x => x !== 'only'); if (w.includes(c.word)) { c.tags.push('only'); ${extra} } });
      d.settings.reviewTag = w.length ? 'only' : ''; d.settings.reviewType = '';
      localStorage.setItem('ielts-flashcards-v1', JSON.stringify(d));`);
    await page.reload();
  };
  try {
    await page.load(url);

    console.log('\nFirst run');
    check('20 seed cards saved on first run', await page.eval(`return t.data().cards.length`) === 20);
    check('all seed cards tagged "week 1", no sentence', await page.eval(`return t.data().cards.every(c => c.tags[0] === 'week 1' && c.example === '')`));
    check('home shows all 20 cards, ready to review', await page.eval(`return t.text('.hero-num') === '20' && t.text('.hero-label') === 'cards' && t.text('#startReviewBtn') === 'Review 20 cards'`),
      await page.eval(`return [t.text('.hero-num'), t.text('.hero-label'), t.text('#startReviewBtn')]`));
    check('no due dates or daily limit on the Review tab', await page.eval(`return !t.$('#newPerDay') && !/\\bdue\\b/i.test(t.text('#view-review'))`), await page.eval(`return t.text('#view-review')`));
    await page.shot('1-home');

    console.log('\nNo horizontal scrolling at phone width (390px)');
    for (const v of ['review', 'cards', 'lookup', 'quiz', 'stats']) {
      await page.eval(`t.click('.tab[data-view="${v}"]')`);
      await sleep(80);
      const w = await page.eval(`return document.documentElement.scrollWidth`);
      check(`${v} view fits in 390px`, w <= 390, w);
      if (v !== 'review') await page.shot('2-' + v);
    }

    console.log('\nAdd a card');
    await page.eval(`t.click('.tab[data-view="cards"]'); t.click('[data-action="add-card"]')`);
    check('add form opens', await page.waitFor(`t.$('#cardDialog').open`));
    await page.eval(`t.type('#f-word', 'Reliable')`);
    check('warns when the word already exists', await page.eval(`return !t.$('#dupWarning').hidden && t.text('#dupWarning').includes('reliable')`));
    await page.eval(`t.type('#f-word', 'resilient (to)'); t.type('#f-meaning', 'able to recover quickly');
      t.type('#f-example', 'Hardy plants are resilient to cold weather.'); t.type('#f-khmer', 'ធន់'); t.type('#f-tags', 'reading, week 2');`);
    check('duplicate warning goes away for a new word', await page.eval(`return t.$('#dupWarning').hidden`));
    await page.shot('3-add-form');
    await page.eval(`t.submit('#cardForm')`);
    check('form closes after save', await page.waitFor(`!t.$('#cardDialog').open`));
    const added = await page.eval(`return t.card('resilient')`);
    check('card saved with partner word split off', added && added.partner === 'to' && added.box === 1, added);
    check('tags saved', added && added.tags.join(',') === 'reading,week 2');
    check('card list shows no due dates', await page.eval(`return !t.$('.badge.due') && !t.text('#cardList').includes('Next:')`));

    console.log('\nSaving a duplicate needs a second press');
    await page.eval(`t.click('[data-action="add-card"]'); t.type('#f-word', 'wealthy'); t.type('#f-meaning', 'rich'); t.type('#f-example', 'x'); t.submit('#cardForm')`);
    check('first press shows "Save anyway"', await page.eval(`return t.$('#cardDialog').open && t.text('#saveCardBtn') === 'Save anyway'`));
    await page.eval(`t.$('#cardDialog').close()`);
    check('duplicate not added when cancelled', await page.eval(`return t.data().cards.filter(c => c.word === 'wealthy').length`) === 1);

    console.log('\nData survives a reload');
    await page.eval(`t.click('#themeToggle')`);
    const theme = await page.eval(`return document.documentElement.dataset.theme`);
    await page.reload();
    check('21 cards after reload', await page.eval(`return t.data().cards.length`) === 21);
    check('added card still there after reload', await page.eval(`return t.card('resilient').example`) === 'Hardy plants are resilient to cold weather.');
    check('dark/light choice kept after reload', await page.eval(`return document.documentElement.dataset.theme`) === theme);
    check('home shows 21 cards', await page.eval(`return t.text('.hero-num')`) === '21');

    console.log('\nReview (normal mode)');
    check('"ask for a sentence" switch is off by default', await page.eval(`return t.$('#askSentence') && !t.$('#askSentence').checked && t.data().settings.askSentence === false`));
    // Turn it on for this session so the reminder flow is tested too
    await page.eval(`t.click('#askSentence')`);
    check('switch turned on is saved', await page.eval(`return t.data().settings.askSentence === true`));
    await page.eval(`t.click('[data-action="mode-normal"]'); t.click('[data-action="start-review"]')`);
    // Cards come in random order: handle the sentence reminder whenever it shows.
    const current = async () => page.eval(`return document.querySelector('.back-word')?.textContent.replace(/ Box \\d$/, '').replace(/ \\(.*\\)$/, '').trim()`);
    let first = await current();
    const firstCard = await page.eval(`return t.card(${JSON.stringify(first)})`);
    if (!firstCard.example) {
      check('reminder opens for a card without a sentence', await page.waitFor(`t.$('#cardDialog').open && !t.$('#sentenceReminder').hidden`));
      check('reminder text', await page.eval(`return t.text('#sentenceReminder').startsWith('Write your own example sentence first!')`));
      await page.shot('4-reminder');
      await page.eval(`t.submit('#cardForm')`);
      check('cannot "Save & continue" without a sentence', await page.eval(`return t.$('#cardDialog').open && !t.$('#formError').hidden`));
      await page.eval(`t.type('#f-example', 'This is my sentence with ${first} in it.'); t.submit('#cardForm')`);
      check('sentence saved, review continues', await page.waitFor(`!t.$('#cardDialog').open && t.$('#flashcard')`));
      check('sentence stored', (await page.eval(`return t.card(${JSON.stringify(first)}).example`)).includes(first));
    }
    check('front shown first (not flipped)', await page.eval(`return !t.$('#flashcard').classList.contains('flipped')`));
    await page.shot('5-front');
    await page.eval(`t.key(' ')`);
    check('Space flips the card', await page.eval(`return t.$('#flashcard').classList.contains('flipped')`));
    check('Got it / Again appear after flipping', await page.eval(`return !!t.$('[data-action="gotit"]') && !!t.$('[data-action="again"]')`));
    await sleep(500);
    await page.shot('6-back');
    await page.eval(`t.click('[data-action="gotit"]')`);
    let c1 = await page.eval(`return t.card(${JSON.stringify(first)})`);
    check('"Got it": box 1 -> 2', c1.box === 2, c1);
    check('counted as correct, review day recorded', c1.timesCorrect === 1 && await page.eval(`return t.data().reviewDays.includes(t.today())`));

    // Second card: skip the reminder, then "Again"
    await sleep(100);
    const second = await current();
    if (await page.eval(`return t.$('#cardDialog').open`)) {
      await page.eval(`t.click('#skipSentenceBtn')`);
      check('"Skip for now" closes the reminder', await page.waitFor(`!t.$('#cardDialog').open`));
    }
    await page.eval(`t.click('#flashcard')`);
    check('tap flips the card', await page.eval(`return t.$('#flashcard').classList.contains('flipped')`));
    await page.eval(`t.click('[data-action="again"]')`);
    let c2 = await page.eval(`return t.card(${JSON.stringify(second)})`);
    check('"Again": back to box 1', c2.box === 1, c2);
    check('counted as wrong', c2.timesWrong === 1);
    check('"Again" adds a repeat: 21 cards + 1 repeat - 2 answered = 20 left', await page.eval(`return t.text('.session-count')`) === '20 left', await page.eval(`return t.text('.session-count')`));

    // Answer the rest with "Got it" (key 2) and check the repeat comes last
    let order = [];
    for (let i = 0; i < 30; i++) {
      if (await page.eval(`return !t.$('#flashcard')`)) break;
      if (await page.eval(`return t.$('#cardDialog').open`)) await page.eval(`t.click('#skipSentenceBtn')`);
      await sleep(30);
      order.push(await current());
      await page.eval(`t.key(' ')`);
      await page.eval(`t.key('2')`);
      await sleep(30);
    }
    check('the "Again" card comes back at the end', order[order.length - 1] === second, order.slice(-3));
    c2 = await page.eval(`return t.card(${JSON.stringify(second)})`);
    check('repeat after "Again" stays in box 1 (practice only)', c2.box === 1 && c2.timesCorrect === 0, c2);
    check('result at the end: score 20/21', await page.eval(`return t.text('.hero-label') === 'Review done' && t.text('#reviewScore') === '20/21'`),
      await page.eval(`return [t.text('.hero-label'), t.text('#reviewScore')]`));
    check('result lists the card to work on', await page.eval(`return t.text('#missedList').includes(${JSON.stringify(second)})`));
    await page.shot('7-done');
    await page.eval(`t.endReview()`);
    check('after the review, all 21 cards can be reviewed again straight away', await page.eval(`return t.text('.hero-num') === '21' && !t.$('#startReviewBtn').disabled`));

    console.log('\nProgress survives a reload');
    await page.reload();
    const boxes = await page.eval(`const s = FlashLogic.computeStats(t.data().cards, t.data().reviewDays, t.today()); return s.boxes`);
    check('box counts kept: 1 in box 1, 20 in box 2', boxes[1] === 1 && boxes[2] === 20, boxes);
    check('streak is 1 day', await page.eval(`return FlashLogic.computeStreak(t.data().reviewDays, t.today())`) === 1);

    console.log('\nReverse mode (type the word)');
    await reviewOnly(['rapidly', 'resilient'], `c.box = 3;`);
    await page.eval(`t.click('[data-action="mode-reverse"]')`);
    check('reverse mode choice saved', await page.eval(`return t.data().settings.reverse`) === true);
    await page.eval(`t.click('[data-action="start-review"]')`);
    await sleep(100);
    if (await page.eval(`return t.$('#cardDialog').open`)) await page.eval(`t.click('#skipSentenceBtn')`);
    const clue = await page.eval(`return t.text('.reverse-clue')`);
    const target = await page.eval(`return t.data().cards.find(c => c.meaning === ${JSON.stringify(clue)}).word`);
    check('meaning shown, word hidden', !(await page.eval(`return t.$('#view-review').textContent.includes(${JSON.stringify(target)})`)));
    const typo = target === 'rapidly' ? 'rappidly' : 'resiliant';
    await page.eval(`t.type('#reverseInput', '${typo}'); t.submit('#reverseForm')`);
    check('wrong spelling detected', await page.eval(`return t.text('.verdict') === 'Not quite'`));
    check('wrong letters highlighted', await page.eval(`return document.querySelectorAll('.spell .wrong, .spell .extra').length > 0`));
    await page.shot('8-spelling');
    let rc = await page.eval(`return t.card(${JSON.stringify(target)})`);
    check('wrong spelling = Again: back to box 1', rc.box === 1, rc);
    await sleep(450);
    await page.eval(`t.click('#nextBtn')`);
    await sleep(100);
    if (await page.eval(`return t.$('#cardDialog').open`)) await page.eval(`t.click('#skipSentenceBtn')`);
    const clue2 = await page.eval(`return t.text('.reverse-clue')`);
    const target2 = await page.eval(`return t.data().cards.find(c => c.meaning === ${JSON.stringify(clue2)}).word`);
    await page.eval(`t.type('#reverseInput', ${JSON.stringify(target2.toUpperCase())}); t.submit('#reverseForm')`);
    check('right spelling in capitals counts as correct', await page.eval(`return t.text('.verdict') === 'Correct! Box 4'`), await page.eval(`return t.text('.verdict')`));
    rc = await page.eval(`return t.card(${JSON.stringify(target2)})`);
    check('correct = Got it: box 3 -> 4', rc.box === 4, rc);
    await sleep(450);
    await page.eval(`t.click('[data-action="end-review"]')`);
    check('"End" in the middle shows the result so far', await page.eval(`return t.text('.hero-label') === 'Review done' && t.text('#reviewScore') === '1/2'`), await page.eval(`return t.text('#view-review')`));
    await page.eval(`t.endReview(); t.click('[data-action="mode-normal"]')`);

    console.log('\nKhmer meaning hidden until asked');
    await reviewOnly(['resilient']);
    await page.eval(`t.click('[data-action="start-review"]'); t.key(' ')`);
    check('Khmer hidden by default', await page.eval(`return t.$('.khmer-box').hidden`));
    await page.eval(`t.click('[data-action="toggle-khmer"]')`);
    check('"Show Khmer" reveals it', await page.eval(`return !t.$('.khmer-box').hidden && t.text('.khmer-box') === 'ធន់'`));
    await page.eval(`t.endReview()`);

    console.log('\nReview only one tag');
    await reviewOnly([]);
    check('tag dropdown on the Review tab, "All tags" by default', await page.eval(`return t.$('#reviewTag').value === '' && t.text('.hero-num') === '21'`));
    check('each tag shows how many cards it has', await page.eval(`const o = [...t.$('#reviewTag').options].map(o => o.textContent); return o.includes('All tags (21)') && o.includes('week 2 (1)') && o.includes('week 1 (20)')`),
      await page.eval(`return [...t.$('#reviewTag').options].map(o => o.textContent)`));
    await page.eval(`t.$('#reviewTag').value = 'week 2'; t.$('#reviewTag').dispatchEvent(new Event('change', { bubbles: true }))`);
    check('choosing "week 2" shows only its cards', await page.eval(`return t.text('.hero-num') === '1' && t.text('.hero-label') === 'card in “week 2”'`), await page.eval(`return t.text('.hero-label')`));
    await page.shot('17-review-tag');
    await page.reload();
    check('tag choice remembered after reload', await page.eval(`return t.$('#reviewTag').value === 'week 2' && t.text('.hero-num') === '1'`));
    const rapidlyBefore = await page.eval(`return JSON.stringify(t.card('rapidly'))`);
    await page.eval(`t.click('[data-action="start-review"]')`);
    check('review session has only the week 2 card', await page.eval(`return t.text('.session-count') === '1 left' && t.text('.card-word').startsWith('resilient')`));
    await page.eval(`t.key(' '); t.key('2')`);
    check('result after that one card', await page.eval(`return t.text('.hero-label') === 'Review done' && t.text('#reviewScore') === '1/1'`));
    await page.eval(`t.endReview()`);
    check('the same card can be reviewed again any time', await page.eval(`return t.text('.hero-num') === '1' && !!t.$('#startReviewBtn')`));
    check('cards in other tags were not touched', await page.eval(`return JSON.stringify(t.card('rapidly'))`) === rapidlyBefore);
    await page.eval(`t.$('#reviewTag').value = ''; t.$('#reviewTag').dispatchEvent(new Event('change', { bubbles: true }))`);
    check('back to "All tags"', await page.eval(`return t.text('.hero-num') === '21' && t.data().settings.reviewTag === ''`));

    console.log('\nSkip to the next word');
    await page.eval(`t.click('#askSentence')`);
    check('"ask for a sentence" switched off', await page.eval(`return t.data().settings.askSentence === false && !t.$('#askSentence').checked`));
    // hardy and humble have no sentence
    await reviewOnly(['rapidly', 'hardy', 'humble'], `if (c.word !== 'rapidly') c.example = '';`);
    check('switch stays off after reload', await page.eval(`return !t.$('#askSentence').checked`));
    await page.eval(`t.click('[data-action="mode-normal"]'); t.click('[data-action="start-review"]')`);
    await sleep(150);
    check('no sentence pop-up when the switch is off', await page.eval(`return !t.$('#cardDialog').open && !!t.$('#flashcard')`));
    check('Skip button next to End', await page.eval(`const b = t.$('[data-action="skip-card"]'); return !!b && b.nextElementSibling.dataset.action === 'end-review'`));
    await page.shot('19-skip-front');
    const cardWord = () => page.eval(`return t.text('.card-word').replace(/ \\(.*\\)$/, '').trim()`);
    const skipped1 = await cardWord();
    const before1 = await page.eval(`return JSON.stringify(t.card(${JSON.stringify(skipped1)}))`);
    await page.eval(`t.click('[data-action="skip-card"]')`);
    check('Skip on the front goes to the next word', await page.eval(`return t.text('.session-count') === '2 left' && !t.$('#flashcard').classList.contains('flipped')`) && (await cardWord()) !== skipped1);
    check('skipped card not graded (nothing changed)', await page.eval(`return JSON.stringify(t.card(${JSON.stringify(skipped1)}))`) === before1);
    // Skip from the back too, using the S key
    const skipped2 = await cardWord();
    const before2 = await page.eval(`return JSON.stringify(t.card(${JSON.stringify(skipped2)}))`);
    await page.eval(`t.key(' ')`);
    await sleep(450);
    await page.shot('20-skip-back');
    await page.eval(`t.key('s')`);
    check('S key skips from the back of the card', await page.eval(`return t.text('.session-count') === '1 left' && !t.$('#flashcard').classList.contains('flipped')`));
    check('second skipped card not graded either', await page.eval(`return JSON.stringify(t.card(${JSON.stringify(skipped2)}))`) === before2);
    const last = await cardWord();
    const lastBefore = await page.eval(`return t.card(${JSON.stringify(last)}).timesCorrect`);
    await page.eval(`t.key(' '); t.key('2')`);
    check('result shows "Skipped: 2"', await page.eval(`return t.text('.hero-label') === 'Review done' && t.text('#view-review .hero').includes('Skipped: 2')`),
      await page.eval(`return t.text('#view-review .hero')`));
    check('the graded card was counted', await page.eval(`return t.card(${JSON.stringify(last)}).timesCorrect`) === lastBefore + 1);
    await page.eval(`t.endReview()`);
    check('home still shows all 3 cards', await page.eval(`return t.text('.hero-num') === '3'`));
    // Reverse mode: Skip works there too
    await page.eval(`t.click('[data-action="mode-reverse"]'); t.click('[data-action="start-review"]')`);
    await sleep(100);
    await page.eval(`t.click('[data-action="skip-card"]')`);
    check('Skip works in Reverse mode', await page.eval(`return t.text('.session-count') === '2 left' && !!t.$('#reverseInput')`));
    await page.eval(`t.click('[data-action="end-review"]')`);
    check('"End" after only skipping goes straight home', await page.eval(`return !!t.$('#reviewTag')`));
    await page.eval(`t.click('[data-action="mode-normal"]')`);
    await reviewOnly(null);

    console.log('\nQuiz');
    const boxesBeforeQuiz = JSON.stringify(await page.eval(`return t.data().cards.map(c => [c.word, c.box, c.nextReview])`));
    await page.eval(`t.click('.tab[data-view="quiz"]')`);
    check('quiz defaults to tag "week 1"', await page.eval(`return t.$('#quizTag').value`) === 'week 1');
    check('quiz count is a "Number of questions" list, 5 by default', await page.eval(`return t.$('#quizCount').value === '5' && t.$('#quizCount').options.length === 11 && t.text('#quizCount option[value="0"]').startsWith('All (')`));
    await page.eval(`t.click('[data-action="start-quiz"]')`);
    check('quiz has 5 questions', await page.eval(`return t.text('#view-quiz .session-count') === 'Question 1 of 5'`), await page.eval(`return t.text('#view-quiz .session-count')`));
    let sawGap = false, sawMeaning = false;
    for (let i = 0; i < 5; i++) {
      const q = await page.eval(`
        const gap = t.$('.gap-sentence');
        const cards = t.data().cards;
        if (gap) {
          const text = gap.textContent;
          const c = cards.find(c => c.example && text.replace('____', c.word.toLowerCase()).toLowerCase() === c.example.toLowerCase());
          return { type: 'gap', answer: c && c.word };
        }
        const clue = t.text('.reverse-clue');
        return { type: 'meaning', answer: cards.find(c => c.meaning === clue).word };`);
      if (q.type === 'gap') sawGap = true; else sawMeaning = true;
      // Get question 1 wrong on purpose, the rest right
      await page.eval(`t.type('#quizInput', ${JSON.stringify(i === 0 ? 'wrongword' : q.answer)}); t.submit('#quizForm')`);
      await sleep(450);
      if (i === 0) await page.shot('9-quiz-answer');
      await page.eval(`t.click('#quizNext')`);
      await sleep(50);
    }
    check('meaning used as clue for cards without a sentence', sawMeaning);
    check('score shown at the end: 4/5', await page.eval(`return t.text('.score-big')`) === '4/5', await page.eval(`return t.text('.score-big')`));
    check('quiz score saved', await page.eval(`const h = t.data().quizHistory; return h.length === 1 && h[0].score === 4 && h[0].total === 5 && h[0].tag === 'week 1'`));
    check('quiz does not change review boxes or dates', JSON.stringify(await page.eval(`return t.data().cards.map(c => [c.word, c.box, c.nextReview])`)) === boxesBeforeQuiz);
    await page.shot('10-score');
    // Gap-fill with a sentence: make a quiz from a tag with one card that has one
    await page.eval(`t.click('[data-action="new-quiz"]'); t.$('#quizTag').value = 'reading'; t.$('#quizTag').dispatchEvent(new Event('change', { bubbles: true })); t.click('[data-action="start-quiz"]')`);
    check('gap-fill replaces the word with ____', await page.eval(`return t.text('.gap-sentence')`) === 'Hardy plants are ____ to cold weather.', await page.eval(`return t.text('.gap-sentence')`));
    await page.shot('11-gapfill');
    await page.eval(`t.type('#quizInput', 'resilient'); t.submit('#quizForm')`);
    check('gap-fill answer checked', await page.eval(`return t.text('.verdict') === 'Correct!'`));
    await sleep(450);
    await page.eval(`t.click('#quizNext')`);
    check('1/1 when the tag has only one card', await page.eval(`return t.text('.score-big')`) === '1/1');

    console.log('\nCopy quiz result');
    const copied = await page.eval(`
      let got = null;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: s => { got = s; return Promise.resolve(); } } });
      t.click('#copyResultBtn');
      await t.wait(50);
      return { text: got, label: t.text('#copyResultBtn') };`);
    const expectedHead = 'Quiz ' + await page.eval(`return FlashLogic.longDate(t.today())`) + ' | reading | Score 1/1';
    check('"Copy result" copies plain text', copied.text === expectedHead + '\nresilient - correct', copied.text);
    check('button confirms the copy', copied.label === 'Copied ✓');
    const fallback = await page.eval(`
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('blocked')) } });
      const exec = document.execCommand; document.execCommand = () => false;
      t.click('#copyResultBtn');
      await t.wait(50);
      document.execCommand = exec;
      const box = t.$('#quizResultText');
      return { shown: !box.hidden, text: box.value };`);
    check('if copying is blocked, the text is shown to copy by hand', fallback.shown && fallback.text.startsWith(expectedHead), fallback);

    console.log('\nWord hidden in the meaning\'s "e.g." example');
    await page.eval(`const d = t.data();
      d.cards.forEach(c => { c.nextReview = t.plus(1); });
      const c = d.cards.find(c => c.word === 'considerably');
      Object.assign(c, { meaning: 'a lot. e.g. Smartphone use rose considerably between 2016 and 2026.', example: '', tags: ['eg test'] });
      d.settings.reviewTag = 'eg test';
      localStorage.setItem('ielts-flashcards-v1', JSON.stringify(d));`);
    await page.reload();
    await page.eval(`t.click('.tab[data-view="quiz"]'); t.$('#quizTag').value = 'eg test'; t.$('#quizTag').dispatchEvent(new Event('change', { bubbles: true })); t.click('[data-action="start-quiz"]')`);
    check('quiz clue hides the word in the e.g. example', await page.eval(`return t.text('.reverse-clue')`) === 'a lot. e.g. Smartphone use rose ____ between 2016 and 2026.', await page.eval(`return t.text('.reverse-clue')`));
    check('the word appears nowhere on the question screen', await page.eval(`return !t.$('#view-quiz').textContent.toLowerCase().includes('considerably')`));
    await page.shot('16-masked-clue');
    await page.eval(`t.click('[data-action="quiz-skip"]')`);
    await sleep(450);
    await page.eval(`t.click('#quizNext')`);
    check('results show the full meaning with the word', await page.eval(`return t.text('.result-list').includes('rose considerably between')`));
    const copied2 = await page.eval(`
      let got = null;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: s => { got = s; return Promise.resolve(); } } });
      t.click('#copyResultBtn'); await t.wait(50); return got;`);
    check('copied text for a wrong answer', copied2 === expectedHead.replace('reading | Score 1/1', 'eg test | Score 0/1') + '\nconsiderably - wrote: (nothing)', copied2);
    await page.eval(`t.click('[data-action="new-quiz"]'); t.click('.tab[data-view="review"]'); t.click('[data-action="mode-reverse"]'); t.click('[data-action="start-review"]')`);
    await sleep(100);
    if (await page.eval(`return t.$('#cardDialog').open`)) await page.eval(`t.click('#skipSentenceBtn')`);
    check('reverse review clue hides the word too', await page.eval(`return t.text('.reverse-clue')`) === 'a lot. e.g. Smartphone use rose ____ between 2016 and 2026.');
    await page.eval(`t.click('[data-action="give-up"]')`);
    check('after answering, the full meaning is shown', await page.eval(`return t.$('#view-review').textContent.includes('rose considerably between')`));
    await page.eval(`t.endReview(); t.click('[data-action="mode-normal"]')`);
    await reviewOnly(null);

    console.log('\nStats');
    await page.eval(`t.click('.tab[data-view="stats"]')`);
    const tiles = await page.eval(`return [...document.querySelectorAll('.tile b')].map(b => b.textContent)`);
    check('total, box 5, streak, accuracy tiles', tiles[0] === '21' && tiles[2] === '1' && /%$/.test(tiles[3]), tiles);
    const bars = await page.eval(`return [...document.querySelectorAll('.box-row .val')].map(v => Number(v.textContent))`);
    check('bar chart has 5 boxes adding up to 21', bars.length === 5 && bars.reduce((a, b) => a + b, 0) === 21, bars);
    await page.shot('12-stats');

    console.log('\nBulk import');
    await page.eval(`t.click('.tab[data-view="cards"]')`);
    check('import/backup buttons are at the top of the Cards tab, above the list',
      await page.eval(`const v = t.$('#view-cards'); return v.firstElementChild.id === 'dataPanel' && !!v.firstElementChild.querySelector('[data-action="bulk"]')
        && t.$('#dataPanel').getBoundingClientRect().bottom <= t.$('#cardList').getBoundingClientRect().top`));
    check('import/backup buttons fit at phone width', await page.eval(`return [...document.querySelectorAll('#dataPanel .btn')].every(b => b.scrollWidth <= b.clientWidth + 1) && document.documentElement.scrollWidth <= 390`));
    await page.shot('2b-cards-top');

    // Import a .txt file (Windows line endings and a byte-order mark, as Notepad may save)
    const txtFile = path.join(WORK, 'words.txt');
    fs.writeFileSync(txtFile, '\uFEFFroutine | the usual things you do every day. e.g. My morning routine starts with coffee. | daily life\r\n' +
      'commute | travel to work every day | daily life\r\n\r\napply (for) | ask formally for a job | work\r\n');
    await page.eval(`t.click('[data-action="bulk-file"]')`);  // opens the file picker (filled in below)
    {
      const { root } = await page.send('DOM.getDocument');
      const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#bulkFile' });
      await page.send('DOM.setFileInputFiles', { nodeId, files: [txtFile] });
    }
    check('"Import .txt file" opens Bulk import with the file loaded', await page.waitFor(`t.$('#bulkDialog').open && t.$('#bulkText').value.startsWith('routine |')`));
    check('says which file was loaded', await page.eval(`return t.text('#bulkFileNote')`) === 'Loaded words.txt (3 lines). Check the preview below, then press Import.');
    check('file preview: 3 new cards, no errors', await page.eval(`const p = t.text('#bulkPreview'); return p.startsWith('3 new cards · 0 to update') && !p.includes('not understood')`), await page.eval(`return t.text('#bulkPreview')`));
    await page.shot('18-txt-file');
    await page.eval(`t.$('#bulkDialog').close()`);
    check('closing without Import adds nothing', await page.eval(`return t.data().cards.length === 21 && !t.card('routine')`));

    await page.eval(`t.click('[data-action="bulk"]')`);
    check('reopened Bulk import starts empty', await page.eval(`return t.$('#bulkText').value === '' && t.$('#bulkFileNote').hidden`));
    const resilientBefore = await page.eval(`return t.card('resilient')`);
    await page.eval(`t.type('#bulkText', [
      'cope (with) | deal with something difficult | week 2',
      'resilient | able to recover quickly after problems | week 2, reading',
      'scarce | not enough | week 2',
      'rapidly | very quickly | week 1',
      'hardy | strong; can survive difficult conditions | week 1, writing',
      'broken line'
    ].join('\\n'))`);
    const preview = await page.eval(`return t.text('#bulkPreview')`);
    check('preview: 2 new, 2 to update', preview.startsWith('2 new cards · 2 to update'), preview);
    check('preview shows what changes', preview.includes('resilient (to): meaning → “able to recover quickly after problems”') && preview.includes('tags week 1 → week 1, writing'), preview);
    check('preview: unchanged word and bad line', preview.includes('already up to date: rapidly') && preview.includes('Line 6'), preview);
    check('button says what will happen', await page.eval(`return t.text('#bulkImportBtn')`) === 'Add 2, update 2');
    await page.shot('13-bulk');
    await page.eval(`t.submit('#bulkForm')`);
    check('new cards added, no duplicates made', await page.eval(`return t.data().cards.length === 23 && t.data().cards.filter(c => c.word === 'resilient').length === 1`));
    check('new card gets the tag from the third column', await page.eval(`const c = t.card('cope'); return c.partner === 'with' && c.tags.join() === 'week 2'`));
    const resilientAfter = await page.eval(`return t.card('resilient')`);
    check('existing card: meaning and tags updated', resilientAfter.meaning === 'able to recover quickly after problems' && resilientAfter.tags.slice().sort().join() === 'reading,week 2', resilientAfter);
    check('existing card: progress, sentence, Khmer and partner kept',
      ['id', 'box', 'nextReview', 'timesCorrect', 'timesWrong', 'example', 'khmer', 'partner'].every(k => resilientAfter[k] === resilientBefore[k]));
    check('tag-only update', await page.eval(`return t.card('hardy').tags.join()`) === 'week 1,writing');
    await page.reload();
    check('bulk updates survive a reload', await page.eval(`return t.card('resilient').meaning`) === 'able to recover quickly after problems');
    await page.eval(`t.click('.tab[data-view="cards"]')`);

    console.log('\nEdit and delete');
    await page.eval(`t.click('[data-id="' + t.card('scarce').id + '"]')`);
    check('edit form opens with the card', await page.waitFor(`t.$('#cardDialog').open && t.$('#f-word').value === 'scarce'`));
    await page.eval(`t.type('#f-meaning', 'not enough; hard to find'); t.type('#f-example', 'Water is scarce in the desert.'); t.submit('#cardForm')`);
    check('edit saved', await page.eval(`return t.card('scarce').meaning`) === 'not enough; hard to find');
    await page.waitFor(`!t.$('#cardDialog').open`);
    await page.eval(`t.click('[data-id="' + t.card('scarce').id + '"]')`);
    await page.waitFor(`t.$('#cardDialog').open && t.$('#f-word').value === 'scarce' && !t.$('#deleteCardBtn').hidden`);
    await page.eval(`t.click('#deleteCardBtn')`);
    check('card deleted (after confirm)', await page.waitFor(`!t.$('#cardDialog').open && !t.card('scarce') && t.data().cards.length === 22`),
      await page.eval(`return { open: t.$('#cardDialog').open, n: t.data().cards.length }`));

    // Regression: reopening the form straight after closing it must not lose the new form's state
    await page.eval(`t.click('[data-id="' + t.card('hardy').id + '"]')`);
    await page.eval(`t.$('#cardDialog').close(); t.click('[data-id="' + t.card('wealthy').id + '"]')`);   // reopen at once
    await sleep(100);  // let the late "close" event arrive
    await page.eval(`t.type('#f-meaning', 'rich; having a lot of money'); t.submit('#cardForm');
      if (t.$('#cardDialog').open && t.text('#saveCardBtn') === 'Save anyway') t.submit('#cardForm');`);  // no sentence yet: confirm
    check('quick close-and-reopen: the new form still saves', await page.waitFor(`!t.$('#cardDialog').open && t.card('wealthy').meaning === 'rich; having a lot of money'`));

    console.log('\nSelect several cards and delete them');
    await page.eval(`t.click('[data-action="select-mode"]')`);
    check('Select shows checkboxes and the selection bar', await page.eval(`return !!t.$('#selectBar') && t.$('.card-item').getAttribute('role') === 'checkbox' && t.text('[data-action="select-mode"]') === 'Done'`));
    check('nothing selected yet, Delete disabled', await page.eval(`return t.text('#selectCount') === '0 selected' && t.$('#deleteSelectedBtn').disabled`));
    await page.eval(`t.click('[data-id="' + t.card('adapt').id + '"]')`);
    check('tapping a card selects it (does not open the edit form)', await page.eval(`return t.text('#selectCount') === '1 selected' && !t.$('#cardDialog').open && t.$('[data-id="' + t.card('adapt').id + '"]').getAttribute('aria-checked') === 'true'`));
    await page.eval(`t.click('[data-id="' + t.card('adapt').id + '"]')`);
    check('tapping again unselects it', await page.eval(`return t.text('#selectCount') === '0 selected'`));
    await page.eval(`t.click('[data-id="' + t.card('adapt').id + '"]'); t.$('#cardTag').value = 'week 2'; t.$('#cardTag').dispatchEvent(new Event('change', { bubbles: true }))`);
    check('changing the filter drops cards that are no longer shown', await page.eval(`return t.text('#selectCount') === '0 selected'`));
    await page.eval(`t.click('#selectAllBtn')`);
    check('"Select all" picks only the cards shown (2 in week 2)', await page.eval(`return t.text('#selectCount') === '2 selected' && t.text('#selectAllBtn') === 'Clear' && t.text('#deleteSelectedBtn') === 'Delete 2'`));
    check('selection bar fits the phone screen', await page.eval(`return document.documentElement.scrollWidth`) <= 390);
    await page.shot('15-select');
    await page.eval(`t.click('#deleteSelectedBtn')`);
    check('selected cards deleted (after confirm)', await page.waitFor(`t.data().cards.length === 20 && !t.card('cope') && !t.card('resilient')`));
    check('select mode ends after deleting', await page.eval(`return !t.$('#selectBar') && !t.$('.card-item.selecting') && t.text('[data-action="select-mode"]') === 'Select'`));
    await page.eval(`t.click('[data-action="select-mode"]'); t.key('Escape')`);
    check('Escape leaves select mode', await page.eval(`return !t.$('#selectBar')`));
    await page.reload();
    check('deleting several survives a reload', await page.eval(`return t.data().cards.length`) === 20);
    await page.eval(`t.click('.tab[data-view="cards"]')`);

    console.log('\nExport and import backup');
    const exported = await page.eval(`
      let blob = null;
      const orig = URL.createObjectURL;
      const origClick = HTMLAnchorElement.prototype.click;
      URL.createObjectURL = b => { blob = b; return orig.call(URL, b); };
      HTMLAnchorElement.prototype.click = function () {};   // don't actually download a file
      t.click('[data-action="export"]');
      URL.createObjectURL = orig;
      HTMLAnchorElement.prototype.click = origClick;
      return JSON.parse(await blob.text());`);
    check('export has all cards', exported.app === 'ielts-flashcards' && exported.cards.length === 20);
    const backupFile = path.join(WORK, 'backup.json');
    exported.cards = exported.cards.slice(0, 2).concat([{ word: 'abundant', meaning: 'more than enough', tags: ['week 3'] }]);
    fs.writeFileSync(backupFile, JSON.stringify(exported));
    const { root } = await page.send('DOM.getDocument');
    const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#backupFile' });
    await page.send('DOM.setFileInputFiles', { nodeId, files: [backupFile] });
    check('import dialog opens', await page.waitFor(`t.$('#restoreDialog').open`));
    check('import summary counts new cards', await page.eval(`return t.text('#restoreSummary').includes('3 cards') && t.text('#restoreSummary').includes('1 of them is')`), await page.eval(`return t.text('#restoreSummary')`));
    await page.eval(`t.click('#restoreMergeBtn')`);
    check('merge adds only the new card', await page.eval(`return t.data().cards.length === 21 && !!t.card('abundant')`));
    await page.send('DOM.setFileInputFiles', { nodeId, files: [backupFile] });
    await page.waitFor(`t.$('#restoreDialog').open`);
    await page.eval(`t.click('#restoreReplaceBtn')`);
    check('replace swaps in the file\'s cards', await page.waitFor(`t.data().cards.length === 3`));
    await page.reload();
    check('restored cards survive a reload', await page.eval(`return t.data().cards.length`) === 3);

    console.log('\nParaphrase card: add with the form');
    const setSelect = (sel, value) => page.eval(`t.$('${sel}').value = ${JSON.stringify(value)}; t.$('${sel}').dispatchEvent(new Event('change', { bubbles: true }))`);
    await page.eval(`t.click('.tab[data-view="cards"]'); t.click('[data-action="add-card"]')`);
    await page.waitFor(`t.$('#cardDialog').open`);
    check('new card is a Word card by default', await page.eval(`return t.$('#f-type [data-type="word"]').getAttribute('aria-pressed') === 'true' && !t.$('#fld-partner').hidden && t.$('#fld-formality').hidden`));
    await page.eval(`t.click('#f-type [data-type="paraphrase"]')`);
    check('Paraphrase type: phrase + paraphrases + formality, no partner/Khmer', await page.eval(`return t.text('#f-wordLabel') === 'Phrase' && t.text('#f-meaningLabel') === 'Paraphrases (2–4)' &&
      !t.$('#fld-formality').hidden && t.$('#fld-partner').hidden && t.$('#fld-khmer').hidden && t.$('#fld-usein').hidden`));
    await page.eval(`t.type('#f-word', 'a lot of'); t.type('#f-meaning', 'a large number of /a great deal of/ numerous');
      t.click('#f-formality [data-formality="formal"]'); t.type('#f-example', 'Numerous studies show this.'); t.type('#f-tags', 'week 5')`);
    await page.shot('21-paraphrase-form');
    await page.eval(`t.submit('#cardForm')`);
    check('paraphrase form closes after save', await page.waitFor(`!t.$('#cardDialog').open`));
    const para = await page.eval(`return t.card('a lot of')`);
    check('paraphrase card saved', para && para.type === 'paraphrase' && para.meaning === 'a large number of / a great deal of / numerous' && para.formality === 'formal' && para.partner === '' && para.box === 1, para);

    console.log('\nPhrase card: form fields');
    await page.eval(`t.click('[data-action="add-card"]')`);
    await page.waitFor(`t.$('#cardDialog').open`);
    await page.eval(`t.click('#f-type [data-type="phrase"]')`);
    check('Phrase type: meaning + "Use it in", no formality', await page.eval(`return t.text('#f-wordLabel') === 'Phrase' && !t.$('#fld-usein').hidden && t.$('#fld-formality').hidden && t.$('#fld-partner').hidden && !t.$('#fld-khmer').hidden`));
    await page.eval(`t.type('#f-word', 'it is widely believed that'); t.type('#f-meaning', 'many people think');
      t.click('#f-useIn [data-use="Speaking"]'); t.click('#f-useIn [data-use="Writing Task 2"]'); t.type('#f-example', 'It is widely believed that exams are stressful.')`);
    await page.shot('22-phrase-form');
    await page.eval(`t.submit('#cardForm')`);
    await page.waitFor(`!t.$('#cardDialog').open`);
    const ph1 = await page.eval(`return t.card('it is widely believed that')`);
    check('phrase card saved with "use in" in order', ph1 && ph1.type === 'phrase' && ph1.useIn.join('|') === 'Writing Task 2|Speaking', ph1);

    console.log('\nBulk import paraphrase and phrase cards');
    await page.eval(`t.click('[data-action="bulk"]')`);
    await page.waitFor(`t.$('#bulkDialog').open`);
    await page.eval(`t.click('#bulkType [data-type="phrase"]')`);
    check('format help changes for phrase cards', await page.eval(`return t.text('#bulkFormat').startsWith('phrase | meaning | use in | example | tag')`));
    await page.eval(`t.type('#bulkText', 'play a vital role in | be very important for | Writing Task 2 / Speaking | Teachers play a vital role in society. | week 5\\nthere was a sharp rise in | something went up fast | Task 1 | | week 5\\nin my view | I think | Reading | x | y')`);
    check('phrase preview: 2 new, 1 line not understood', await page.eval(`return t.text('#bulkPreview').startsWith('2 new phrase cards') && t.text('#bulkPreview').includes('Line 3')`), await page.eval(`return t.text('#bulkPreview')`));
    await page.shot('23-bulk-phrase');
    await page.eval(`t.submit('#bulkForm')`);
    const vital = await page.eval(`return t.card('play a vital role in')`);
    check('phrase cards imported with "use in" and example', vital && vital.type === 'phrase' && vital.useIn.join('|') === 'Writing Task 2|Speaking' && vital.example === 'Teachers play a vital role in society.' && vital.tags.join() === 'week 5', vital);
    await page.eval(`t.click('[data-action="bulk"]')`);
    await page.waitFor(`t.$('#bulkDialog').open`);
    await page.eval(`t.click('#bulkType [data-type="paraphrase"]')`);
    await page.eval(`t.type('#bulkText', 'PARAPHRASE CARDS (format: phrase | synonyms | example | tag)\\nget better | improve / make progress | neutral | Her English improved a lot. | week 5\\na lot of | a large number of / a great deal of / numerous / plenty of | | week 5')`);
    check('paraphrase preview: 1 new, 1 update', await page.eval(`return t.text('#bulkPreview').startsWith('1 new paraphrase card · 1 to update') && t.text('#bulkPreview').includes('paraphrases →')`), await page.eval(`return t.text('#bulkPreview')`));
    check('heading line in the list is skipped, not imported', await page.eval(`return t.text('#bulkHeadings') === 'Skipped 1 heading line (not cards): line 1' && !t.text('#bulkPreview').includes('not understood')`),
      await page.eval(`return t.text('#bulkPreview')`));
    await page.eval(`t.submit('#bulkForm')`);
    check('no junk card from the heading', await page.eval(`return !t.data().cards.some(c => c.word.startsWith('PARAPHRASE'))`));
    const gb = await page.eval(`return t.card('get better')`);
    check('paraphrase card imported with formality', gb && gb.type === 'paraphrase' && gb.formality === 'neutral' && gb.meaning === 'improve / make progress', gb);
    check('existing paraphrase updated, not doubled', await page.eval(`return t.data().cards.filter(c => c.word === 'a lot of').length === 1 && t.card('a lot of').meaning.endsWith('plenty of') && t.card('a lot of').example === 'Numerous studies show this.'`));

    console.log('\nCard type filter on the Cards tab');
    await setSelect('#cardType', 'paraphrase');
    check('only paraphrase cards listed', await page.eval(`const w = [...document.querySelectorAll('.card-item-word')].map(e => e.textContent); return w.length === 2 && w.includes('a lot of') && w.includes('get better')`),
      await page.eval(`return [...document.querySelectorAll('.card-item-word')].map(e => e.textContent)`));
    check('type options show counts', await page.eval(`const o = [...t.$('#cardType').options].map(o => o.textContent); return o.includes('All types (8)') && o.includes('Word (3)') && o.includes('Paraphrase (2)') && o.includes('Phrase (3)')`),
      await page.eval(`return [...t.$('#cardType').options].map(o => o.textContent)`));
    check('paraphrase badge and formality shown in the list', await page.eval(`return t.text('.card-item .badge.type-paraphrase') === 'Paraphrase' && !!t.$('.card-item .badge.formality')`));
    await page.eval(`t.click('[data-action="add-card"]')`);
    await page.waitFor(`t.$('#cardDialog').open`);
    check('"+ Add" while filtering paraphrases starts a paraphrase card', await page.eval(`return t.$('#f-type [data-type="paraphrase"]').getAttribute('aria-pressed') === 'true'`));
    await page.eval(`t.$('#cardDialog').close()`);
    await sleep(50);
    await page.shot('24-cards-paraphrase');
    await setSelect('#cardType', 'phrase');
    check('phrase filter shows "use in" badges', await page.eval(`return document.querySelectorAll('.card-item').length === 3 && t.$('.card-item .badge.use') !== null`));
    await setSelect('#cardType', '');

    console.log('\nReview paraphrase cards (type a paraphrase, then flip)');
    await page.reload();
    await page.eval(`t.click('[data-action="mode-normal"]')`);
    check('Review tab has a card type filter', await page.eval(`const o = [...t.$('#reviewType').options].map(o => o.textContent); return o.includes('Paraphrase (2)') && o.includes('Phrase (3)') && o.includes('All types (8)')`),
      await page.eval(`return [...t.$('#reviewType').options].map(o => o.textContent)`));
    await setSelect('#reviewType', 'paraphrase');
    check('choosing Paraphrase shows only those', await page.eval(`return t.text('.hero-num') === '2' && t.text('.hero-label').includes('(Paraphrase cards)') && t.data().settings.reviewType === 'paraphrase'`),
      await page.eval(`return t.text('.hero-label')`));
    await page.shot('25-review-type');
    await page.eval(`t.click('[data-action="start-review"]')`);
    await sleep(100);
    const frontWord = () => page.eval(`return t.text('.card-word')`);
    let pw = await frontWord();
    check('front: paraphrase badge, phrase and an optional typing box', await page.eval(`return t.text('.face.front .badge.type-paraphrase') === 'Paraphrase' && !!t.$('#paraInput') && t.text('.tap-hint').startsWith('Say or type a paraphrase')`));
    const firstSyn = await page.eval(`return FlashLogic.synonymsOf(t.card(${JSON.stringify(pw)}))[1]`);
    await page.eval(`t.type('#paraInput', ${JSON.stringify(firstSyn.toUpperCase())}); t.submit('#paraForm')`);
    check('Enter in the box flips the card', await page.eval(`return t.$('#flashcard').classList.contains('flipped') && t.$('#paraForm').hidden`));
    check('typed paraphrase found on the list (any case), and highlighted', await page.eval(`return t.text('#paraResult').includes('is on the list') && t.text('.syn-list li.hit') === ${JSON.stringify(firstSyn)}`),
      await page.eval(`return [t.text('#paraResult'), t.text('.syn-list li.hit')]`));
    await sleep(450);
    await page.shot('26-paraphrase-back');
    await page.eval(`t.key('2')`);
    check('paraphrase card graded like any card: box 2', await page.eval(`return t.card(${JSON.stringify(pw)}).box === 2`));
    pw = await frontWord();
    await page.eval(`t.type('#paraInput', 'zzz'); t.click('[data-action="flip"]')`);
    check('a paraphrase not on the list is shown as such; you still grade it', await page.eval(`return t.text('#paraResult').includes('is not on the list') && !!t.$('[data-action="again"]')`));
    await page.eval(`t.click('[data-action="again"]')`);
    check('"Again" works for paraphrase cards', await page.eval(`return t.card(${JSON.stringify(pw)}).box === 1`));
    // The repeat: flip with Space without typing anything
    await sleep(50);
    await page.eval(`t.key(' ')`);
    check('Space flips without typing; no result line', await page.eval(`return t.$('#flashcard').classList.contains('flipped') && t.text('#paraResult') === ''`));
    await page.eval(`t.key('2')`);
    check('paraphrase review done', await page.eval(`return t.text('.hero-label') === 'Review done'`));
    await page.eval(`t.endReview()`);

    console.log('\nReview phrase cards');
    await setSelect('#reviewType', 'phrase');
    await page.eval(`t.click('[data-action="start-review"]')`);
    await sleep(100);
    const phw = await frontWord();
    check('phrase front: badge, no typing box', await page.eval(`return t.text('.face.front .badge.type-phrase') === 'Phrase' && !t.$('#paraInput')`));
    await page.eval(`t.key(' ')`);
    const phCard = await page.eval(`return t.card(${JSON.stringify(phw)})`);
    check('phrase back: meaning and "Use it in"', await page.eval(`return t.text('.back-meaning') === ${JSON.stringify(phCard.meaning)}`) &&
      (phCard.useIn.length === 0 || await page.eval(`return t.text('.use-in').includes(${JSON.stringify(phCard.useIn[0])})`)));
    await sleep(450);
    await page.shot('27-phrase-back');
    await page.eval(`t.endReview()`);

    console.log('\nReverse mode: paraphrase and phrase cards');
    await page.eval(`t.click('[data-action="mode-reverse"]')`);
    await setSelect('#reviewType', 'paraphrase');
    await page.eval(`t.click('[data-action="start-review"]')`);
    await sleep(100);
    let rclue = await page.eval(`return t.text('.reverse-clue')`);
    check('reverse paraphrase: shows the phrase, asks for one paraphrase', await page.eval(`return t.text('#view-review .back-label') === 'Write a paraphrase for' && t.$('#reverseInput').placeholder === 'Type one paraphrase'`));
    let rsyn = await page.eval(`return FlashLogic.synonymsOf(t.card(${JSON.stringify(rclue)})).slice(-1)[0]`);
    await page.eval(`t.type('#reverseInput', ${JSON.stringify(' ' + rsyn.toUpperCase() + ' ')}); t.submit('#reverseForm')`);
    check('any listed paraphrase is correct (case ignored)', await page.eval(`return t.text('.verdict').startsWith('Correct!') && t.text('.syn-list li.hit') === ${JSON.stringify(rsyn)}`));
    check('correct paraphrase moves the card up a box', await page.eval(`return t.card(${JSON.stringify(rclue)}).box >= 2`));
    await sleep(450);
    await page.eval(`t.click('#nextBtn')`);
    await sleep(100);
    rclue = await page.eval(`return t.text('.reverse-clue')`);
    rsyn = await page.eval(`return FlashLogic.synonymsOf(t.card(${JSON.stringify(rclue)}))[0]`);
    const rtypo = rsyn.slice(0, -1) + (rsyn.slice(-1) === 'x' ? 'y' : 'x');
    await page.eval(`t.type('#reverseInput', ${JSON.stringify(rtypo)}); t.submit('#reverseForm')`);
    check('a near miss shows the spelling against the closest paraphrase', await page.eval(`return t.text('.verdict') === 'Not quite' && document.querySelectorAll('.spell .wrong').length > 0 && document.querySelectorAll('.syn-list li').length >= 2`));
    await page.shot('28-reverse-paraphrase');
    check('wrong paraphrase = Again: box 1', await page.eval(`return t.card(${JSON.stringify(rclue)}).box === 1`));
    await page.eval(`t.endReview()`);
    await setSelect('#reviewType', 'phrase');
    await page.eval(`t.click('[data-action="start-review"]')`);
    await sleep(100);
    const pclue = await page.eval(`return t.text('.reverse-clue')`);
    const ptarget = await page.eval(`return t.data().cards.find(c => c.type === 'phrase' && FlashLogic.maskWord(c.meaning, c.word) === ${JSON.stringify(pclue)}).word`);
    check('reverse phrase: meaning shown, type the phrase', await page.eval(`return t.$('#reverseInput').placeholder === 'Type the phrase'`));
    await page.eval(`t.type('#reverseInput', ${JSON.stringify(ptarget)}); t.submit('#reverseForm')`);
    check('typing the phrase right is correct', await page.eval(`return t.text('.verdict').startsWith('Correct!')`));
    await page.eval(`t.endReview(); t.click('[data-action="mode-normal"]')`);
    await setSelect('#reviewType', '');

    console.log('\nQuiz: card type filter and paraphrase questions');
    await page.eval(`t.click('.tab[data-view="quiz"]')`);
    await setSelect('#quizTag', '');
    await setSelect('#quizType', 'paraphrase');
    check('quiz type filter saved, pool is the 2 paraphrase cards', await page.eval(`return t.data().settings.quizType === 'paraphrase' && [...t.$('#quizType').options].some(o => o.selected && o.textContent === 'Paraphrase (2)')`));
    check('quiz info explains paraphrase questions', await page.eval(`return t.text('#view-quiz .panel').includes('2 paraphrase cards: type any one paraphrase.')`), await page.eval(`return t.text('#view-quiz .panel p.small')`));
    await page.eval(`t.click('[data-action="start-quiz"]')`);
    const qp1 = await page.eval(`return t.text('#view-quiz .reverse-clue')`);
    check('paraphrase question shows the phrase', await page.eval(`return t.text('#view-quiz .back-label') === 'Write a paraphrase for' && t.$('#quizInput').placeholder === 'Type one paraphrase'`));
    const qs1 = await page.eval(`return FlashLogic.synonymsOf(t.card(${JSON.stringify(qp1)})).slice(-1)[0]`);
    await page.eval(`t.type('#quizInput', ${JSON.stringify(qs1.toUpperCase())}); t.submit('#quizForm')`);
    check('any listed paraphrase is right in the quiz', await page.eval(`return t.text('.verdict') === 'Correct!' && t.text('.syn-list li.hit') === ${JSON.stringify(qs1)}`));
    await page.shot('29-quiz-paraphrase');
    await sleep(450);
    await page.eval(`t.click('#quizNext')`);
    await page.eval(`t.type('#quizInput', 'many'); t.submit('#quizForm')`);
    check('a paraphrase not on the list is wrong; right answers listed', await page.eval(`return t.text('.verdict') === 'Not quite' && document.querySelectorAll('.syn-list li').length >= 2`));
    await sleep(450);
    await page.eval(`t.click('#quizNext')`);
    check('paraphrase quiz score 1/2', await page.eval(`return t.text('.score-big') === '1/2' && t.text('#view-quiz .hero-label').includes('Paraphrase cards')`));
    check('quiz history remembers the card type', await page.eval(`const h = t.data().quizHistory.slice(-1)[0]; return h.type === 'paraphrase' && h.score === 1`));
    const resultText = await page.eval(`return FlashLogic.formatQuizResult({ date: t.today(), tag: '', type: 'paraphrase', questions: [], answers: [] })`);
    check('copied result header names the card type', resultText.includes('| Paraphrase cards |'));
    await page.eval(`t.click('[data-action="new-quiz"]')`);
    await setSelect('#quizType', 'phrase');
    await page.eval(`t.click('[data-action="start-quiz"]')`);
    check('phrase quiz: gap-fill or meaning, asks for the phrase', await page.eval(`return ['Type the missing phrase', 'Type the phrase'].includes(t.$('#quizInput').placeholder)`));
    await page.eval(`t.click('[data-action="quit-quiz"]')`);
    await setSelect('#quizType', '');

    console.log('\nReview any time: no deadlines, result at the end');
    await page.eval(`const d = t.data(); d.settings.reviewTag = 'week 5'; d.settings.reviewType = ''; d.settings.reverse = false;
      localStorage.setItem('ielts-flashcards-v1', JSON.stringify(d));`);
    await page.reload();
    await page.eval(`t.click('.tab[data-view="review"]')`);
    check('"week 5" shows all 4 of its cards, even ones just reviewed', await page.eval(`return t.text('.hero-num') === '4' && t.text('#startReviewBtn') === 'Review 4 cards'`),
      await page.eval(`return [t.text('.hero-num'), t.text('#startReviewBtn')]`));
    await page.eval(`t.click('#startReviewBtn')`);
    for (let i = 0; i < 4; i++) { await page.eval(`t.key(' '); t.key('2')`); await sleep(30); }
    check('result: 4/4', await page.eval(`return t.text('.hero-label') === 'Review done' && t.text('#reviewScore') === '4/4' && !t.$('#missedList')`));
    await page.shot('31-review-result');
    check('no limit: no "New set" button', await page.eval(`return t.text('#reviewSameBtn') === 'Same 4 cards again' && !t.$('#reviewNewSetBtn')`));
    await page.eval(`t.click('#reviewSameBtn')`);
    check('"Same 4 cards again" starts straight away with all 4', await page.eval(`return t.text('.session-count') === '4 left'`));
    await page.eval(`t.key(' '); t.key('1')`);
    await sleep(30);
    await page.eval(`t.click('[data-action="end-review"]')`);
    check('"End" shows the result so far, with the card to work on', await page.eval(`return t.text('#reviewScore') === '0/1' && document.querySelectorAll('#missedList li').length === 1`));
    await page.eval(`t.endReview()`);
    check('back home, all 4 still there to review', await page.eval(`return t.text('.hero-num') === '4' && !!t.$('#startReviewBtn')`));

    console.log('\nA tag + type with no cards says why, with a fix');
    await setSelect('#reviewType', 'word');
    check('no word cards in "week 5": message says what the tag has', await page.eval(`return t.text('.hero-num') === '0' && !t.$('#startReviewBtn') &&
      t.text('#reviewEmpty').includes('No word cards in “week 5”.') && t.text('#reviewEmpty').includes('This tag has 2 paraphrase, 2 phrase cards.')`),
      await page.eval(`return t.text('#reviewEmpty')`));
    await page.shot('32-review-empty');
    await page.eval(`t.click('[data-action="review-all-types"]')`);
    check('"All types" fixes it', await page.eval(`return t.data().settings.reviewType === '' && t.text('.hero-num') === '4' && !!t.$('#startReviewBtn')`));
    await setSelect('#reviewType', 'word');
    await page.eval(`t.click('[data-action="review-all-tags"]')`);
    check('"All tags" fixes it too', await page.eval(`return t.data().settings.reviewTag === '' && t.text('.hero-num') === '3'`));
    await setSelect('#reviewType', '');
    await page.eval(`t.click('.tab[data-view="quiz"]')`);
    await setSelect('#quizTag', 'week 5');
    await setSelect('#quizType', 'word');
    check('quiz: same help when a tag + type is empty', await page.eval(`return !t.$('[data-action="start-quiz"]') && t.text('#quizEmpty').includes('No word cards in “week 5”.')`),
      await page.eval(`return t.text('#view-quiz')`));
    await page.eval(`t.click('[data-action="quiz-all-types"]')`);
    check('quiz "All types" fixes it', await page.eval(`return t.data().settings.quizType === '' && !!t.$('[data-action="start-quiz"]')`));

    console.log('\nHow many cards: limit a review or quiz inside a tag + type');
    await page.eval(`t.click('.tab[data-view="review"]')`);
    await setSelect('#reviewTag', '');
    await setSelect('#reviewType', '');
    const allN = Number(await page.eval(`return t.text('.hero-num')`));
    check('review "How many" defaults to All', await page.eval(`return t.$('#reviewCount').value === '0' && t.text('#reviewCount option[value="0"]') === 'All (${allN})'`));
    await setSelect('#reviewCount', '5');
    check('saved, and the button says 5 of N', await page.eval(`return t.data().settings.reviewCount === 5 && t.text('#startReviewBtn') === 'Review 5 of ${allN} cards'`),
      await page.eval(`return t.text('#startReviewBtn')`));
    await page.shot('33-review-how-many');
    await page.eval(`t.click('#startReviewBtn')`);
    check('the review has 5 cards', await page.eval(`return t.text('.session-count') === '5 left'`), await page.eval(`return t.text('.session-count')`));
    const seen1 = [];
    for (let i = 0; i < 5; i++) {
      seen1.push(await page.eval(`return t.text('#flashcard .card-word')`));
      await page.eval(`t.key(' '); t.key('2')`); await sleep(30);
    }
    check('5 different cards', new Set(seen1).size === 5, seen1);
    check('result: 5/5 with "Same 5 cards again" and "New set of 5"', await page.eval(`return t.text('#reviewScore') === '5/5' && t.text('#reviewSameBtn') === 'Same 5 cards again' && t.text('#reviewNewSetBtn') === 'New set of 5'`));
    await page.shot('34-review-limited-result');
    await page.eval(`t.click('#reviewSameBtn')`);
    const seen2 = [];
    for (let i = 0; i < 5; i++) {
      seen2.push(await page.eval(`return t.text('#flashcard .card-word')`));
      await page.eval(`t.key(' '); t.key('2')`); await sleep(30);
    }
    check('"Same cards again" repeats exactly those 5', JSON.stringify([...seen2].sort()) === JSON.stringify([...seen1].sort()), [seen1, seen2]);
    await page.eval(`t.click('#reviewNewSetBtn')`);
    check('"New set" starts another 5', await page.eval(`return t.text('.session-count') === '5 left'`));
    await page.eval(`t.endReview()`);
    await setSelect('#reviewType', 'phrase');
    check('limit bigger than the tag + type: reviews all of them', await page.eval(`return t.text('#startReviewBtn') === 'Review 3 cards'`), await page.eval(`return t.text('#startReviewBtn')`));
    await setSelect('#reviewType', '');
    await setSelect('#reviewCount', '0');
    check('back to All', await page.eval(`return t.text('#startReviewBtn') === 'Review ${allN} cards'`));
    await page.eval(`t.click('.tab[data-view="quiz"]')`);
    await setSelect('#quizTag', '');
    await setSelect('#quizType', '');
    await setSelect('#quizCount', '0');
    check('quiz "All": one question per card', await page.eval(`t.click('[data-action="start-quiz"]'); return t.text('#view-quiz .session-count') === 'Question 1 of ${allN}'`),
      await page.eval(`return t.text('#view-quiz .session-count')`));
    await page.eval(`t.click('[data-action="quit-quiz"]')`);
    await setSelect('#quizCount', '15');
    check('quiz 15 with fewer cards: says so and uses all', await page.eval(`return t.data().settings.quizCount === 15 && t.text('#view-quiz').includes('so the quiz will have ${allN} questions')`));
    await setSelect('#quizCount', '5');
    check('quiz 5: picked at random', await page.eval(`return t.text('#view-quiz').includes('5 cards picked at random from ${allN}')`));
    await page.shot('35-quiz-how-many');

    console.log('\nStats without due dates');
    await page.eval(`t.click('.tab[data-view="stats"]')`);
    await page.eval(`window.scrollTo(0, document.body.scrollHeight)`);
    await sleep(100);
    await page.shot('36-stats-version');
    check('version line is not hidden behind the tab bar', await page.eval(`return t.$('#appVersion').getBoundingClientRect().bottom <= t.$('.tabbar, nav').getBoundingClientRect().top`));
    check('Stats shows the version', await page.eval(`return t.text('#appVersion') === 'Version v1.0.4'`), await page.eval(`return t.text('#appVersion')`));
    check('stats: cards per type, no "due"', await page.eval(`return t.text('#typeCounts') === 'Words: 3 · Paraphrases: 2 · Phrases: 3' && !/\\bdue\\b/i.test(t.text('#view-stats'))`),
      await page.eval(`return [t.text('#typeCounts'), t.text('#view-stats')]`));
    await page.eval(`t.click('.tab[data-view="review"]')`);
    const w2 = await page.eval(`return document.documentElement.scrollWidth`);
    check('review home fits in 390px', w2 <= 390, w2);

    console.log('\nLook up a word (dictionary API stubbed, no internet needed)');
    await page.eval(`
      window.__fetched = [];
      window.fetch = async (url) => {
        window.__fetched.push(url);
        const w = decodeURIComponent(url.split('/').pop());
        if (w === 'offline') throw new TypeError('Failed to fetch');
        if (w === 'zzznotaword') return { ok: false, status: 404, json: async () => ({ title: 'No Definitions Found' }) };
        return { ok: true, status: 200, json: async () => [{
          word: w,
          phonetics: [{ text: '/juːˈbɪk.wɪ.təs/', audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/' + w + '-us.mp3' },
                      { audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/' + w + '-uk.mp3' }],
          meanings: [
            { partOfSpeech: 'adjective', definitions: [
              { definition: 'Being everywhere at once.', example: 'Mobile phones are ubiquitous.' },
              { definition: 'Seeming to be everywhere.' },
              { definition: 'Very common.', example: 'Coffee shops are ubiquitous here.' },
              { definition: 'A fourth meaning that is not shown.' }] }]
        }] };
      };
      window.__played = [];
      window.__recordingsWork = true;
      window.Audio = function (src) { this.play = () => { window.__played.push(src); return window.__recordingsWork ? Promise.resolve() : Promise.reject(new Error('404')); }; };
      window.__spoken = [];
      window.SpeechSynthesisUtterance = function (text) { this.text = text; };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        getVoices: () => [{ lang: 'en-GB', name: 'British' }, { lang: 'en_US', name: 'American' }],
        cancel() {}, speak(u) { window.__spoken.push([u.text, u.lang, u.voice && u.voice.name]); } } });`);
    await page.eval(`t.click('.tab[data-view="lookup"]')`);
    check('Look up tab: search box, focused', await page.eval(`return !!t.$('#lookupInput') && document.activeElement === t.$('#lookupInput')`));
    await page.eval(`t.$('#lookupInput').value = '  Ubiquitous '; t.submit('#lookupForm')`);
    check('result shows the word, pronunciation and audio buttons', await page.waitFor(`t.$('#lookupFound')`) && await page.eval(`return t.text('#lookupWord') === 'ubiquitous' &&
      t.text('#lookupPhonetic') === '/juːˈbɪk.wɪ.təs/' && [...document.querySelectorAll('[data-action="lookup-audio"]')].map(b => b.textContent).join() === '▶ UK,▶ US'`),
      await page.eval(`return t.text('#lookupResult')`));
    check('asks the free Dictionary API for the word', await page.eval(`return window.__fetched.slice(-1)[0] === 'https://api.dictionaryapi.dev/api/v2/entries/en/ubiquitous'`));
    check('only the first 3 meanings, with examples', await page.eval(`return document.querySelectorAll('#lookupMeanings li').length === 3 &&
      t.text('#lookupMeanings').includes('e.g. Mobile phones are ubiquitous.') && !t.text('#lookupMeanings').includes('fourth')`));
    check('card preview: word | meaning. e.g. example | looked up', await page.eval(`return t.text('#lookupPreview') === 'ubiquitous | Being everywhere at once. e.g. Mobile phones are ubiquitous. | looked up'`),
      await page.eval(`return t.text('#lookupPreview')`));
    check('"Open in Cambridge" link, new tab', await page.eval(`const a = t.$('#lookupFound .lookup-actions .cam-link');
      return a.href === 'https://dictionary.cambridge.org/dictionary/english/ubiquitous' && a.target === '_blank' && a.rel === 'noopener'`));
    await page.eval(`t.click('[data-action="lookup-audio"][data-accent="UK"]')`);
    await sleep(50);
    check('▶ UK plays the dictionary recording when it works', await page.eval(`return (window.__played[0] || '').endsWith('ubiquitous-uk.mp3') && window.__spoken.length === 0`));
    await page.eval(`window.__recordingsWork = false; t.click('[data-action="lookup-audio"][data-accent="US"]')`);
    await sleep(50);
    check('recording missing (404): the built-in American voice reads the word', await page.eval(`return JSON.stringify(window.__spoken) === '[["ubiquitous","en-US","American"]]'`),
      await page.eval(`return window.__spoken`));
    await page.eval(`t.click('[data-action="lookup-audio"][data-accent="UK"]')`);
    await sleep(50);
    check('after that, ▶ UK goes straight to the British voice', await page.eval(`return window.__played.length === 2 && JSON.stringify(window.__spoken[1]) === '["ubiquitous","en-GB","British"]'`),
      await page.eval(`return [window.__played, window.__spoken]`));
    await page.eval(`document.querySelectorAll('#lookupMeanings input')[2].click()`);
    check('choosing another meaning changes the preview', await page.eval(`return t.text('#lookupPreview') === 'ubiquitous | Very common. e.g. Coffee shops are ubiquitous here. | looked up'`));
    await page.shot('37-lookup');
    await page.eval(`t.$('#lookupFound .lookup-actions').scrollIntoView({ block: 'center' })`);
    await sleep(2800); // let the toast fade
    await page.shot('37b-lookup-actions');
    const wf = await page.eval(`return document.documentElement.scrollWidth`);
    check('look up result fits in 390px', wf <= 390, wf);
    check('result panel is not wider than the screen', await page.eval(`return t.$('#lookupFound').getBoundingClientRect().right <= 390 && t.$('#lookupForm button').getBoundingClientRect().right <= 390`),
      await page.eval(`return [t.$('#lookupFound').getBoundingClientRect().right, t.$('#lookupForm button').getBoundingClientRect().right]`));
    const before = await page.eval(`return t.data().cards.length`);
    await page.eval(`t.click('#lookupAdd')`);
    check('"Add to my cards" makes the card', await page.eval(`const c = t.data().cards.find(c => c.word === 'ubiquitous');
      return t.data().cards.length === ${before} + 1 && c && c.type === 'word' && c.meaning === 'Very common. e.g. Coffee shops are ubiquitous here.' &&
        JSON.stringify(c.tags) === '["looked up"]' && c.box === 1`));
    check('says it was added; button now "Added"', await page.eval(`return t.text('#lookupMsg').startsWith('Added “ubiquitous” to your cards') && t.$('#lookupAdd').disabled && t.text('#lookupAdd') === 'Added ✓'`));
    await page.eval(`t.$('#lookupInput').value = 'UBIQUITOUS'; t.submit('#lookupForm')`);
    await page.waitFor(`t.$('#lookupFound')`);
    check('looking it up again: says it already exists, cannot add twice', await page.eval(`return t.text('#lookupMsg').includes('“ubiquitous” is already in your cards (looked up)') && t.$('#lookupAdd').disabled && !t.$('#lookupPreview')`),
      await page.eval(`return t.text('#lookupResult')`));
    await page.eval(`t.click('#lookupAdd')`);
    check('no meaning choice once it is in your cards', await page.eval(`return !t.$('#lookupMeanings input')`));
    check('still only one "ubiquitous"', await page.eval(`return t.data().cards.filter(c => c.word === 'ubiquitous').length === 1`));
    await page.shot('38-lookup-exists');
    const existing = await page.eval(`return t.data().cards.find(c => c.type === 'word' && c.word !== 'ubiquitous').word`);
    await page.eval(`t.$('#lookupInput').value = ${JSON.stringify(existing)}; t.submit('#lookupForm')`);
    await page.waitFor(`t.$('#lookupFound')`);
    check('a word already in your cards is flagged', await page.eval(`return t.text('#lookupMsg').includes('is already in your cards')`));
    await page.eval(`t.click('[data-action="lookup-edit"]')`);
    check('"Open my card" opens it in the form', await page.waitFor(`t.$('#cardDialog').open && t.$('#f-word').value === ${JSON.stringify(existing)}`));
    check('the form has an "Open in Cambridge" link too', await page.eval(`return !t.$('#f-cambridge').hidden && t.$('#f-cambridge').href === FlashLogic.cambridgeUrl(${JSON.stringify(existing)})`));
    await page.eval(`t.$('#cardDialog').close()`);
    await sleep(50);
    await page.eval(`t.$('#lookupInput').value = 'zzznotaword'; t.submit('#lookupForm')`);
    check('not found: "Word not found. Try Cambridge" with the button', await page.waitFor(`t.$('#lookupNotFound')`) && await page.eval(`return t.text('#lookupNotFound').startsWith('Word not found. Try Cambridge') &&
      t.$('#lookupNotFound .cam-link').href === 'https://dictionary.cambridge.org/dictionary/english/zzznotaword'`));
    await page.shot('39-lookup-not-found');
    await page.eval(`t.$('#lookupInput').value = 'offline'; t.submit('#lookupForm')`);
    check('no internet: says so, Cambridge button still there', await page.waitFor(`t.$('#lookupNotFound')`) && await page.eval(`return t.text('#lookupNotFound').includes('Couldn’t reach the dictionary') && !!t.$('#lookupNotFound .cam-link')`));
    const wl = await page.eval(`return document.documentElement.scrollWidth`);
    check('look up page fits in 390px', wl <= 390, wl);

    console.log('\nCambridge button on every card');
    await page.eval(`t.click('.tab[data-view="cards"]')`);
    check('each card in the list has a Cambridge link to its word', await page.eval(`const rows = [...document.querySelectorAll('#cardList .card-row')];
      return rows.length > 0 && rows.every(r => { const a = r.querySelector('.cam-link'); const c = t.data().cards.find(c => c.id === r.querySelector('.card-item').dataset.id);
        return a && a.target === '_blank' && a.href === FlashLogic.cambridgeUrl(c.word); })`));
    check('phrase cards link with "-" between words', await page.eval(`const c = t.data().cards.find(c => c.word.includes(' '));
      const u = c && FlashLogic.cambridgeUrl(c.word); return !c || (u.includes('-') && !u.includes('%20') && !u.includes(' '))`));
    await page.eval(`document.addEventListener('click', e => { if (e.target.closest('.cam-link')) e.preventDefault(); }, true);
      t.click('#cardList .cam-link')`);
    await sleep(100);
    check('tapping the Cambridge link does not open the edit form', await page.eval(`return !t.$('#cardDialog').open`));
    await page.eval(`t.click('[data-action="select-mode"]')`);
    check('no Cambridge links in select mode', await page.eval(`return !t.$('#cardList .cam-link')`));
    await page.eval(`t.click('[data-action="select-mode"]')`);
    await page.shot('40-cards-cambridge');
    const wc = await page.eval(`return document.documentElement.scrollWidth`);
    check('cards list with Cambridge links fits in 390px', wc <= 390, wc);
    await page.eval(`t.click('[data-action="add-card"]')`);
    await page.waitFor(`t.$('#cardDialog').open`);
    check('new card form: no Cambridge link until a word is typed', await page.eval(`return t.$('#f-cambridge').hidden`));
    await page.eval(`t.$('#f-word').value = 'look after'; t.$('#f-word').dispatchEvent(new Event('input', { bubbles: true }))`);
    check('typing a word shows the link (look-after)', await page.eval(`return !t.$('#f-cambridge').hidden && t.$('#f-cambridge').href.endsWith('/english/look-after')`));
    await page.eval(`t.$('#cardDialog').close()`);

    console.log('\nBuilt-in word lists: add them with one tap');
    await page.eval(`t.click('.tab[data-view="cards"]')`);
    check('Cards tab: "Add built-in word lists" button at the top', await page.eval(`return t.text('#packsBtn') === 'Add built-in word lists' && !!t.$('#dataPanel #packsBtn')`));
    check('the lists are not downloaded until you open them', await page.eval(`return !window.FLASH_PACKS && !document.querySelector('script[src*="packs.js"]')`));
    const mine = await page.eval(`const c = t.data().cards.find(c => c.type === 'paraphrase' && c.word === 'a lot of'); return c && { id: c.id, box: c.box, meaning: c.meaning }`);
    const nBefore = await page.eval(`return t.data().cards.length`);
    await page.eval(`t.click('#packsBtn')`);
    check('Word lists box opens and lists the 5 lists', await page.waitFor(`t.$('#packsDialog').open && document.querySelectorAll('#packList .pack').length === 5`, 6000),
      await page.eval(`return t.text('#packsBody')`));
    check('each list shows its type, size and how many are new', await page.eval(`const items = [...document.querySelectorAll('#packList .pack')].map(li => li.textContent);
      return items[0].includes('IELTS 300 words') && items[0].includes('Word') && items[0].includes('300 cards') && items[0].includes('300 new') &&
        items[3].includes('Paraphrase') && items[4].includes('Phrase')`), await page.eval(`return [...document.querySelectorAll('#packList .pack')].map(li => li.textContent)`));
    check('a paraphrase you already have is counted as already in your cards', await page.eval(`return t.text('#packList .pack[data-pack="paraphrase-150"] .pack-new').includes('already in your cards')`),
      await page.eval(`return t.text('#packList .pack[data-pack="paraphrase-150"]')`));
    await page.shot('41-word-lists');
    const wPacks = await page.eval(`return document.documentElement.scrollWidth`);
    check('Word lists box fits in 390px', wPacks <= 390 && await page.eval(`return t.$('#packsDialog').getBoundingClientRect().right <= 390`), wPacks);
    check('Word lists box has space around its content', await page.eval(`const d = t.$('#packsDialog').getBoundingClientRect(), l = t.$('#packList').getBoundingClientRect(); return l.left - d.left >= 12 && d.right - l.right >= 12`),
      await page.eval(`const d = t.$('#packsDialog').getBoundingClientRect(), l = t.$('#packList').getBoundingClientRect(); return [d.left, l.left, l.right, d.right]`));
    await page.eval(`t.click('[data-action="pack-add"][data-pack="words-300"]')`);
    check('"Add 300" adds the first list', await page.eval(`return t.data().cards.length === ${nBefore} + 300 && t.data().cards.filter(c => c.tags.includes('daily life')).length > 0`),
      await page.eval(`return t.data().cards.length - ${nBefore}`));
    check('says what was added; that list now shows "All in your cards"', await page.eval(`return t.text('#packsMsg').startsWith('Added 300 cards from “IELTS 300 words”') &&
      t.text('#packList .pack[data-pack="words-300"] .pack-new') === 'All in your cards ✓' && t.$('#packList .pack[data-pack="words-300"] button').disabled`));
    const expectAll = await page.eval(`return FlashLogic.cardsFromPacks(window.FLASH_PACKS, t.data().cards, t.today()).flat().length`);
    check('"Add all lists" shows how many new cards it adds', await page.eval(`return t.text('#packsAddAll') === 'Add all lists (${expectAll} new cards)'`), await page.eval(`return t.text('#packsAddAll')`));
    await page.eval(`t.click('#packsAddAll')`);
    check('"Add all lists" adds the rest in one tap', await page.eval(`return t.data().cards.length === ${nBefore} + 300 + ${expectAll}`));
    check('no word twice (same word and type)', await page.eval(`const k = t.data().cards.map(c => c.type + ':' + c.word.toLowerCase()); return new Set(k).size === k.length`));
    check('your own card was left as it was', await page.eval(`const c = t.data().cards.find(c => c.id === ${JSON.stringify(mine && mine.id)}); return !!c && c.box === ${mine && mine.box} && c.meaning === ${JSON.stringify(mine && mine.meaning)}`));
    check('then everything shows as added', await page.eval(`return t.$('#packsAddAll').disabled && t.text('#packsAddAll') === 'You have every word in these lists ✓' &&
      [...document.querySelectorAll('#packList .pack button')].every(b => b.disabled)`));
    await page.shot('42-word-lists-done');
    await page.eval(`t.$('#packsDialog').close()`);
    check('cards list behind it is updated', await page.eval(`return t.text('#view-cards').includes(t.data().cards.length + ' cards')`), await page.eval(`return t.text('#cardCount') || ''`));
    await page.eval(`t.click('.tab[data-view="review"]')`);
    check('the new tags can be chosen on the Review tab', await page.eval(`return [...t.$('#reviewTag').options].some(o => o.value === 'daily life') && [...t.$('#reviewTag').options].some(o => o.value === 'phrase')`));

    console.log('\nUpdates reach a phone that already has the app saved for offline use');
    check('offline copy (service worker) is installed', await page.eval(`const r = await Promise.race([navigator.serviceWorker.ready, t.wait(10000)]); return !!(r && r.active)`));
    const appJs = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const cssText = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
    // A soft reload goes through the service worker, like opening the app on a phone.
    const softReload = async () => {
      await page.send('Page.reload', {});
      await sleep(300);
      await page.waitFor(`document.readyState === 'complete' && document.querySelector('#view-review .panel')`, 8000);
    };
    await softReload();
    check('page is served by the offline copy', await page.eval(`return !!navigator.serviceWorker.controller`));
    // The website gets a new version
    server.overrides.set('/js/app.js', appJs.replace(/APP_VERSION = 'v[^']*'/, "APP_VERSION = 'v9.9.9'"));
    server.overrides.set('/css/styles.css', cssText + '\n.tabbar { outline: 3px solid rgb(1, 2, 3); }');
    await softReload();
    await page.eval(`t.click('.tab[data-view="stats"]')`);
    check('the very next time the app opens, the new app file is used', await page.eval(`return t.text('#appVersion') === 'Version v9.9.9'`),
      await page.eval(`return t.text('#appVersion')`));
    check('…and the new style file too', await page.eval(`return getComputedStyle(t.$('.tabbar')).outlineColor === 'rgb(1, 2, 3)'`),
      await page.eval(`return getComputedStyle(t.$('.tabbar')).outlineColor`));
    // No internet: the saved copy (now the new version) still works
    server.offline = true;
    await softReload();
    await page.eval(`t.click('.tab[data-view="stats"]')`);
    check('offline: the app still opens from the saved copy, already updated', await page.eval(`return t.text('#appVersion') === 'Version v9.9.9' && !!t.$('.tile')`),
      await page.eval(`return t.text('#view-stats')`));
    await page.eval(`t.click('.tab[data-view="lookup"]')`);
    check('offline: Look up page opens', await page.eval(`return !!t.$('#lookupInput')`));
    server.offline = false;
    server.overrides.clear();
    await softReload();
    await page.eval(`t.click('.tab[data-view="stats"]')`);
    check('back online: the current version again', await page.eval(`return t.text('#appVersion') === 'Version v1.0.4'`));
    check('only one saved copy, named after this version', await page.eval(`return (await caches.keys()).join() === 'ielts-flashcards-v1.0.4'`),
      await page.eval(`return caches.keys()`));

    console.log('\nDark mode screenshot');
    await page.eval(`document.documentElement.dataset.theme = 'dark'; t.click('.tab[data-view="stats"]')`);
    await page.shot('14-dark');

    check('no JavaScript errors in the page', page.errors.length === 0, page.errors);
  } finally {
    proc.kill();
    server.close();
    await sleep(800);
    for (let i = 0; i < 10; i++) {
      try { fs.rmSync(WORK, { recursive: true, force: true }); break; } catch { await sleep(500); }
    }
  }
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}

run().catch(err => { console.error(err); process.exit(1); });
