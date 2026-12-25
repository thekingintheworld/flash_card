# IELTS Flashcards

A flashcard web app for learning IELTS vocabulary, paraphrases and useful phrases, with spaced repetition (a Leitner system with 5 boxes).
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

When you upload a new version, open the app twice to see it (the first open refreshes the offline copy in the background).

## Your data

- Cards are saved in **this browser on this device** (`localStorage`). Another phone or browser starts empty.
- To move cards or keep a backup: **Cards → Export backup** saves a `.json` file. **Import backup** reads it back. You can choose to *add new cards and keep yours* or to *replace all your cards*.
- Clearing your browser's site data deletes the cards, so export a backup now and then.
- The first time the app opens, it loads 20 starter cards (tag `week 1`) with empty example sentences.

## How it works

**Three card types.** All of them use the same boxes, the same daily limit and the same review screen.

| Type | Front | Back |
|------|-------|------|
| **Word** | the word (and partner word, e.g. *adapt (to)*) | meaning, your example sentence, Khmer |
| **Paraphrase** | a common word or phrase, e.g. *a lot of* | 2–4 paraphrases (*a large number of / a great deal of / numerous*), formality (informal / neutral / formal), an example sentence |
| **Phrase** | a useful IELTS chunk, e.g. *play a vital role in* | meaning, **Use it in** (Writing Task 1 / Writing Task 2 / Speaking), an example sentence, Khmer |

Choose the type at the top of the **Add card** form or the **Bulk import** box. The **Card type** filter (All / Word / Paraphrase / Phrase) is on the Cards, Review and Quiz tabs.

**Review (Leitner boxes)**

| Box | Reviewed every |
|-----|----------------|
| 1 | day |
| 2 | 2 days |
| 3 | 4 days |
| 4 | 7 days |
| 5 | 14 days |

- New cards start in Box 1 and are due straight away, up to the daily limit.
- **New cards per day** (Review tab, default **10**): the most cards you start for the first time each day. Cards you have reviewed before always come when they're due. Extra new cards wait for the next days (oldest first). The limit counts all card types and tags together. Choose *No limit* to see every new card at once. Raising the limit lets more in straight away.
- **Tag** and **Type** (top of the Review tab): choose *All tags* or one tag, e.g. *week 2*, and *All types* or one card type. The number and **Review today** then cover only those cards. Each choice shows how many are due, and your choices are remembered.
- **Got it** moves a card up one box (Box 5 stays in Box 5). Its next review is today + that box's interval.
- **Again** moves a card back to Box 1, due tomorrow, and shows it again at the end of today's session. That repeat is practice only: getting it right doesn't move it up, so it stays in Box 1 for tomorrow.
- **Normal mode:** you see the word (and partner word, e.g. *vulnerable (to)*), recall the meaning, then tap the card or press **Space** to flip. On a keyboard: **1** or **←** = Again, **2** or **→** = Got it.
- **Paraphrase cards:** you see the phrase. Say a paraphrase, or type one in the box under the card (it's optional), then flip (Enter in the box, **Show answer**, a tap on the card or **Space**). If you typed something, the back tells you whether it's on the list and highlights it. You still press Got it or Again yourself.
- **Phrase cards:** like word cards; the back also shows where to use the phrase.
- **Reverse mode:** you see the meaning and type the word (or the phrase, for phrase cards). Spelling must match exactly (capital letters don't matter). Wrong letters are highlighted. A correct answer counts as *Got it*, a wrong one as *Again*. For **paraphrase cards** you see the phrase and type any one of its paraphrases. Any listed one is right. If your answer is close to one of them, the spelling mistakes are shown.
- **Practise all N cards** (Review tab, under Review today): go through every card in the chosen tag and type at any time, due or not, as often as you like. It works in Normal and Reverse mode, and *Again* still brings a card back at the end. Practice **doesn't change** your boxes, review dates, right/wrong counts or streak, so your real review schedule stays the same. If you got a card wrong in practice, it still comes up on its review day as usual.
- **Skip** (next to **End** at the top) goes straight to the next word: no flipping, grading or typing needed. On a keyboard, press **S**. It works in both modes. A skipped card isn't marked right or wrong and stays due, so it comes back in your next review. The end-of-session summary shows how many you skipped.
- Cards without your own example sentence show *"No example sentence yet"* with a **Write one** button on the back. The pop-up asking for a sentence is **off by default**. To turn it back on, tick *"Ask me to write an example sentence for cards that have none"* on the Review tab. When it's on, the edit form opens for those cards with *"Write your own example sentence first!"*, and you can write one or tap **Skip for now**.
- **Show Khmer** reveals the Khmer meaning, which is hidden by default.

**Quiz** (for the Saturday test): choose a tag, a card type and 5 or 10 questions. Each question is your example sentence with the word replaced by `____`. Other forms of the word also work (e.g. *organised*, *varieties*, *plays a vital role in*), and then the answer is the form used in the sentence. Cards without a sentence use the meaning as the clue. **Paraphrase cards** show the phrase, and you type any one paraphrase. Every listed paraphrase is accepted, in any capitals, and a note in brackets is optional (*numerous (+ plural noun)* accepts *numerous*). Quizzes don't change your boxes.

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

**Stats:** total cards, cards due today, cards in each box, review streak (days in a row with at least one review; it stays alive until the end of today if you reviewed yesterday), accuracy (first answers in reviews: right ÷ all), cards of each type, and how many new cards you started today.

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
sw.js                 offline cache (works when served over http/https)
manifest.webmanifest  "Add to Home Screen" details
icon.svg              app icon
tests/                logic, storage and browser tests
scripts/serve.mjs     small local web server
```
