# IELTS Flashcards

A flashcard web app for learning IELTS vocabulary, paraphrases and useful phrases. Review or quiz any of your cards at any time, by tag and card type; each card has a box (1–5) that shows how well you know it.
It's a single page: no login, no ads, no server. Your cards are saved in your browser, so it works offline.

## Run it

**On a computer:** double-click `index.html`. That's all.

**With a local web server** (optional; needed only to test offline caching):

```bash
npm start          # or: node scripts/serve.mjs 8080
```

Then open http://localhost:8080.

## Put it online (GitHub Pages)

You need a free GitHub account. Then you can open the app on your phone from anywhere.

1. Create a new repository on GitHub, for example `ielts-flashcards`.
2. Upload the project files: on the repository page, click **Add file → Upload files** and drag in everything in this folder (`index.html`, `css/`, `js/`, `sw.js`, `manifest.webmanifest`, `icon.svg`). You don't need `tests/`, `scripts/` or `package.json` for the website, but uploading them does no harm.
   Or, with git:
   ```bash
   git init
   git add .
   git commit -m "IELTS flashcards"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/ielts-flashcards.git
   git push -u origin main
   ```
3. On GitHub go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and click **Save**.
4. After a minute or two the app is live at `https://YOUR-NAME.github.io/ielts-flashcards/`.
5. On your phone, open that address and choose **Add to Home Screen** (Safari: Share button; Chrome: ⋮ menu). It then opens like an app and works without internet.

When you put a new version online, the app picks it up the next time it's opened with internet: when online it always loads the newest files from the website, and it uses the saved offline copy only when there's no internet (or the network takes more than 4 seconds). Check the version at the bottom of the Stats tab.

*Updating from v1.0.2 or older:* those versions kept showing the saved copy. Close the app completely and open it again (twice if Stats still shows the old version). Don't clear the website's data in your browser settings: that would delete your cards.

## Your data

- Cards are saved in **this browser on this device** (`localStorage`). Another phone or browser starts empty.
- To move cards or keep a backup: **Cards → Export backup** saves a `.json` file. **Import backup** reads it back. You can choose to *add new cards and keep yours* or to *replace all your cards*.
- Clearing your browser's site data deletes the cards, so export a backup now and then.
- The first time the app opens, it loads 20 starter cards (tag `week 1`) with empty example sentences.

## How it works

**Three card types.** All of them use the same boxes and the same review screen.

| Type | Front | Back |
|------|-------|------|
| **Word** | the word (and partner word, e.g. *adapt (to)*) | meaning, your example sentence, Khmer |
| **Paraphrase** | a common word or phrase, e.g. *a lot of* | 2–4 paraphrases (*a large number of / a great deal of / numerous*), formality (informal / neutral / formal), an example sentence |
| **Phrase** | a useful IELTS chunk, e.g. *play a vital role in* | meaning, **Use it in** (Writing Task 1 / Writing Task 2 / Speaking), an example sentence, Khmer |

Choose the type at the top of the **Add card** form or the **Bulk import** box. The **Card type** filter (All / Word / Paraphrase / Phrase) is on the Cards, Review and Quiz tabs.

**Review: any card, any time**

There are no due dates and no daily limit. A review goes through the cards in the tag and type you choose, in random order, as often as you like: all of them, or only as many as you pick under **How many**.

- **Tag** and **Type** (top of the Review tab): choose *All tags* or one tag, e.g. *week 2*, and *All types* or one card type. Each choice shows how many cards it has, and your choices are remembered. **Review N cards** starts the review.
- **How many** (under Tag and Type): *All*, or 5, 10, 15, 20, 25, 30, 40, 50, 75 or 100 cards picked at random from that tag + type. The button then says, for example, **Review 20 of 150 cards**. If the tag + type has fewer cards than you picked, the review uses all of them.
- If a tag + type has no cards (for example *Paraphrase* in a tag that only has word cards), the Review tab says so, tells you what that tag does have, and gives you **All types** / **All tags** buttons. The Quiz tab does the same.
- **Boxes** show how well you know a card: **Got it** moves it up one box (Box 5 stays in Box 5), **Again** sends it back to Box 1 and shows it again at the end of this review. That repeat is practice only, so it stays in Box 1. Use **Sort: Lowest box** on the Cards tab to see the cards you know least.
- **The result** comes at the end: your score (right first time), Got it / Again / Skipped, and a **To work on** list of the cards you pressed Again for. **Same N cards again** reviews exactly those cards again. When you chose a number under How many, **New set of N** picks another N at random. **End** in the middle of a review shows the result so far.
- **Normal mode:** you see the word (and partner word, e.g. *vulnerable (to)*), recall the meaning, then tap the card or press **Space** to flip. On a keyboard: **1** or **←** = Again, **2** or **→** = Got it.
- **Paraphrase cards:** you see the phrase. Say a paraphrase, or type one in the box under the card (it's optional), then flip (Enter in the box, **Show answer**, a tap on the card or **Space**). If you typed something, the back tells you whether it's on the list and highlights it. You still press Got it or Again yourself.
- **Phrase cards:** like word cards; the back also shows where to use the phrase.
- **Reverse mode:** you see the meaning and type the word (or the phrase, for phrase cards). Spelling must match exactly (capital letters don't matter). Wrong letters are highlighted. A correct answer counts as *Got it*, a wrong one as *Again*. For **paraphrase cards** you see the phrase and type any one of its paraphrases. Any listed one is right. If your answer is close to one of them, the spelling mistakes are shown.
- **Skip** (next to **End** at the top) goes straight to the next word: no flipping, grading or typing needed. On a keyboard, press **S**. It works in both modes. A skipped card isn't marked right or wrong. The result shows how many you skipped.
- Cards without your own example sentence show *"No example sentence yet"* with a **Write one** button on the back. The pop-up asking for a sentence is **off by default**. To turn it back on, tick *"Ask me to write an example sentence for cards that have none"* on the Review tab. When it's on, the edit form opens for those cards with *"Write your own example sentence first!"*, and you can write one or tap **Skip for now**.
- **Show Khmer** reveals the Khmer meaning, which is hidden by default.

**Quiz** (for the Saturday test): choose a tag, a card type and the **Number of questions**: 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, or *All* (one question for every card in that tag + type). The questions are picked at random. Each question is your example sentence with the word replaced by `____`. Other forms of the word also work (e.g. *organised*, *varieties*, *plays a vital role in*), and then the answer is the form used in the sentence. Cards without a sentence use the meaning as the clue. **Paraphrase cards** show the phrase, and you type any one paraphrase. Every listed paraphrase is accepted, in any capitals, and a note in brackets is optional (*numerous (+ plural noun)* accepts *numerous*). Quizzes don't change your boxes.

Wherever the meaning is shown as a clue (quiz questions and hints, and Reverse review mode), the word itself and its forms (-s, -es, -ed, -ing, -ly, -ies, e.g. *organised*, *varieties*, *humbly*, *looked after*) are replaced with `____`, so an "e.g." example doesn't give the answer away. The full meaning is shown after you answer.

**Copy result** on the score screen copies the result as plain text, ready to paste to a teacher or a chat:

```
Quiz 24 Dec 2026 | week 1 | Score 3/5
considerably - wrote: (nothing)
recruitment - wrote: frecruite
rapidly - correct
a lot of - correct: numerous
get better (improve / make progress) - wrote: go up
…
```

When you chose a card type, the first line says so, e.g. `Quiz 24 Dec 2026 | week 1 · Paraphrase | Score 3/5`.

If the browser blocks copying, the text appears in a box so you can select it and copy it by hand.

**Look up** (tab with the magnifying glass): type an English word and tap **Look up**. The app asks the free [Dictionary API](https://dictionaryapi.dev/) (`https://api.dictionaryapi.dev/api/v2/entries/en/<word>`, needs internet) and shows the word, its pronunciation (phonetic, plus ▶ UK / ▶ US sound buttons: the dictionary's recording when it has a working one, otherwise your device's built-in British or American voice reads the word, since many of the dictionary's sound files are missing) and its first 3 meanings with their part of speech and example sentence. If a word has more than one part of speech, you see one meaning of each first (e.g. a verb and a noun for *run*).
- Tap a meaning to choose it, then **Add to my cards**. It makes a word card in the bulk-import format `word | meaning. e.g. example | looked up`: the meaning, the dictionary's example after "e.g." (if there is one) and the tag **looked up**. Add your own example sentence later with **Edit the card**.
- If the word is already one of your cards, it says so (with **Open my card**) and doesn't add it twice.
- **Open in Cambridge** opens the word in the [Cambridge Dictionary](https://dictionary.cambridge.org/) in a new tab (spaces become "-", e.g. *look after* → `…/english/look-after`). If the word isn't found, or there's no internet, the page says **Word not found. Try Cambridge** (or that the dictionary couldn't be reached) with the same button.
- Every card on the **Cards** tab has a **Cambridge ↗** button too (hidden while selecting cards), and so does the add/edit card form, under the word.

**Stats:** total cards, cards known well (Box 5), cards in each box, review streak (days in a row with at least one review; it stays alive until the end of today if you reviewed yesterday), accuracy (first answers in reviews: right ÷ all) and cards of each type. The bottom of the Stats tab shows the app version (e.g. *Version v1.0.4*), so you can tell when the website has the latest update. If you change the app, raise `APP_VERSION` in `js/app.js`, the `?v=` numbers in `index.html` and `CACHE` in `sw.js` together (a test checks that they match). The new cache name makes every phone throw away its old offline copy.

**Delete several cards:** on the Cards tab, tap **Select**, tap the cards you want (or **Select all** for every card the current search or tag filter shows), then **Delete**. Changing the filter takes hidden cards out of the selection, so you only delete cards you can see. Press **Done**, **✕** or **Esc** to stop selecting.

**Bulk import:** first choose the **Card type** at the top of the box. For word cards, paste one card per line as `word | meaning` or `word | meaning | tag`, for example `rapidly | very quickly | week 1`. The tag column can hold several tags separated by commas (`week 1, reading`). Put partner words in brackets: `adapt (to) | change to fit a new situation`. The *Tags for every line* box adds its tags to every line.

A word you already have is **updated instead of added twice**: its meaning is replaced, and its tags are replaced if the line (or the box) gives any; with no tag it keeps its tags. Its box, review dates, right/wrong counts, example sentence and Khmer meaning are kept. If the same word is on more than one line, the last line is used. The preview shows exactly what will be added and what will change before you press Import.

**Paraphrase cards:** `phrase | paraphrase 1 / paraphrase 2 / paraphrase 3 | example | tag`

```
a lot of | a large number of / a great deal of / numerous | Numerous studies show this. | week 3
a lot of | a large number of / numerous | formal | Numerous studies show this. | week 3
get better | improve / make progress
```

Separate the paraphrases with `/`. The formality is optional: add a column with `informal`, `neutral` or `formal` anywhere after the paraphrases. The app recognises it by the word.

**Phrase cards:** `phrase | meaning | use in | example | tag`

```
play a vital role in | be very important for | Writing Task 2 / Speaking | Teachers play a vital role in society. | week 3
there was a sharp rise in | something went up fast | Task 1 | | week 3
```

*Use in* takes *Writing Task 1*, *Writing Task 2* and *Speaking*, separated by `/` or `,`. Short forms work too: *Task 1*, *WT2*, *W1*, *Speaking Part 2*. Anything else is reported as a line not understood.

For paraphrase and phrase cards the columns are read in order, and you can leave out the ones at the end. To skip a column in the middle, leave it empty: `get better | improve / make progress | | week 3` has no example but has a tag. Without the empty column, `week 3` would be read as the example.

A card you already have **of the same type** is updated (the same text as a word card and as a phrase card are two different cards). Example, formality and *use in* are replaced only when the line gives them.

**Built-in word lists:** **Cards → Add built-in word lists** opens the lists that come with the app:

| List | Type | Cards |
|------|------|-------|
| IELTS 300 words | Word | 300 (12 topic tags, e.g. *daily life*, *education*) |
| Part 2: general words | Word | 307 (general adjectives / nouns & phrases / verbs) |
| Part 3: topic words | Word | 398 (16 topic tags) |
| 150 paraphrases | Paraphrase | 150 |
| 150 useful phrases | Phrase | 150 |

Each list shows how many of its words you don't have yet. **Add** adds one list; **Add all lists** adds every list in one tap. Only new words are added: a card you already have (same word and card type) is left exactly as it is, with its box, sentence and Khmer, and a word that is in two lists is added once. The lists are downloaded only when you open the box, and they work offline after that.

To change the lists: edit or add the `.txt` files in `word/` (the bulk-import format of their card type), list a new file in `PACKS` at the top of `scripts/build-packs.mjs`, then run `node scripts/build-packs.mjs` to rebuild `js/packs.js`. A test fails if `js/packs.js` is out of date or a list has a line the app can't read.

**Import a .txt file:** a list saved as a text file in the same format (one card per line, in the format of the chosen card type) can be loaded with **Cards → Import .txt file**, or with **Load .txt file** inside Bulk import. The file's lines appear in the box with the same preview, and nothing is added until you press Import.

**Headings and notes in a list are skipped**, so you can keep them in your files: lines starting with `#` or `//`, lines containing `format:` (e.g. `PARAPHRASE CARDS (format: phrase | synonyms | example | tag)`), a row of column names (`phrase | meaning | use in | example | tag`), and lines without `|` that are in capitals (`PHRASE CARDS`) or end with `:` (`Week 3:`). The preview says which lines were skipped. Put each card type in its own file and choose that type before importing.

Because `|` separates the columns, a meaning can't contain `|`. With more than three columns, the last one is the tag.

## Tests

Needs [Node.js](https://nodejs.org) 22 or newer. There's nothing to install.

```bash
npm test                 # logic tests: boxes, dates, spelling, quiz, import/export, save/reload
npm run test:browser     # runs the real app in headless Edge or Chrome: adds cards, reviews, reloads, quizzes…
```

The browser test uses a throwaway browser profile in `.test-browser/` and deletes it afterwards.
Add `-- --screenshots` to save phone-size screenshots in `.test-screenshots/`.
If your browser is somewhere unusual, set `BROWSER=/path/to/chrome`.

## Files

```
index.html            the page
css/styles.css        styles (light and dark)
js/logic.js           scheduling, parsing, spelling check, quiz, saving (no DOM, so it's testable)
js/app.js             the user interface
js/packs.js           built-in word lists (made from word/ by scripts/build-packs.mjs)
word/                 the word lists as .txt files
sw.js                 offline cache (works when served over http/https)
manifest.webmanifest  "Add to Home Screen" details
icon.svg              app icon
tests/                logic, storage and browser tests
scripts/serve.mjs     small local web server
scripts/build-packs.mjs  rebuilds js/packs.js from word/
```
