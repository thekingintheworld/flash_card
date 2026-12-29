// Builds js/packs.js (the built-in word lists) from the .txt files in word/.
//   node scripts/build-packs.mjs          write js/packs.js
//   node scripts/build-packs.mjs --check  exit 1 if js/packs.js is out of date (used by the tests)
// To add a list: put the .txt file in word/, add a line to PACKS below, run this script.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'js', 'packs.js');

// type: word | paraphrase | phrase (the bulk import format of that card type)
export const PACKS = [
  { id: 'words-300', name: 'IELTS 300 words', file: 'IELTS_300_words.txt', type: 'word' },
  { id: 'words-general-300', name: 'Part 2: general words', file: 'IELTS_words_part2_general_300.txt', type: 'word' },
  { id: 'words-topics-400', name: 'Part 3: topic words', file: 'IELTS_words_part3_topics_400.txt', type: 'word' },
  { id: 'paraphrase-150', name: '150 paraphrases', file: 'IELTS_paraphrase_150.txt', type: 'paraphrase' },
  { id: 'phrase-150', name: '150 useful phrases', file: 'IELTS_phrase_150.txt', type: 'phrase' }
];

export function buildPacks() {
  const packs = PACKS.map(p => ({
    id: p.id,
    name: p.name,
    type: p.type,
    file: p.file,
    text: fs.readFileSync(path.join(ROOT, 'word', p.file), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim() + '\n'
  }));
  return '/* Built-in word lists. Made by scripts/build-packs.mjs from the files in word/.\n' +
    '   Do not edit by hand: change the .txt files, then run  node scripts/build-packs.mjs */\n' +
    '(function (root) {\n' +
    '  var PACKS = ' + JSON.stringify(packs, null, 1) + ';\n' +
    "  if (typeof module === 'object' && module.exports) module.exports = PACKS;\n" +
    '  else root.FLASH_PACKS = PACKS;\n' +
    "})(typeof self !== 'undefined' ? self : this);\n";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = buildPacks();
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== out) {
      console.error('js/packs.js is out of date: run  node scripts/build-packs.mjs');
      process.exit(1);
    }
    console.log('js/packs.js is up to date');
  } else {
    fs.writeFileSync(OUT, out);
    console.log(`Wrote js/packs.js (${PACKS.length} lists, ${(out.length / 1024).toFixed(0)} KB)`);
  }
}
