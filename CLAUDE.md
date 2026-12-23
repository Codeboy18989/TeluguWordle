# Wordulu: working rules

Wordulu is a free daily Telugu word game: plain HTML, CSS and JavaScript with no build step, and Firebase Firestore for shared data. Netlify publishes `main` to wordulu.netlify.app. `README.md` describes the features and files.

This repository is public. Everything in it, including commit messages and pull requests, can be read by players.

## Never without a clear yes from the owner

- Merge to `main`, push to `main`, or open a pull request. Each yes covers only the work discussed at that time.
- Add ads, accounts, tracking or anything players must pay for.

Work on a branch, and check whether `main` has moved before opening a pull request.

## Keep out of this repository

- **Upcoming answers and clues.** Not in code, tests, commit messages or pull requests. Use past words or made-up schedules in examples.
- Passwords, private keys, email addresses, and the names of testers or players.

## How to work

- **Big feature:** show a plan or a mock first, and build after it is approved. **Small fix:** go ahead on the branch.
- **Bug report:** reproduce it first, then say in plain words what is wrong before fixing it. If a report could mean two things, say how you understood it.
- **Before asking to merge:** run the checks, and share the Netlify preview link so the change can be tried on a phone first.
- **Be honest about testing.** Say what was not tested, such as a real phone or the live database.
- **Explain in plain language**, without jargon. Say what players will notice.
- **Remove what a new feature replaces.** No duplicate buttons, screens or settings.

## Product principles

- The daily word is free, forever. No ads for now.
- Count totals, never people: no names, cookies or IDs.
- Players keep their own phone keyboard by default. The Telugu and English keyboards are one tap away.
- Keep instructions short. Teach by doing, one tip at a time.
- Don't punish near misses: accept different English spellings, and give credit for a partly right letter.
- Telugu text should sound natural and spoken, mixed with English where people would mix it.

## Telugu rules that are easy to break

- A consonant has a built-in "a": మ is "ma". Without a vowel it needs a pollu: మ్. While someone types, show అమ్మ్ until the last "a" of "amma" arrives.
- One tile is one written letter, with its conjuncts and signs: అమ్మ is అ + మ్మ. Always split words with `TeluguUtils.splitTeluguWord`, never by character.
- Answers are 2 to 5 letters long.
- ఎ and ఏ are different letters. ఏ and ఏం share a letter and earn partial credit.
- Check each clue against its word: could it point to a different word, or give the answer away? "Why?" is wrong for ఏమి (what).

## Code that needs care

- **Never add to, remove from or reorder `targetWordList`** in `js/word-list.js`. The automatic daily word depends on its order and length, so any change gives every unplanned day a different word. Add new words to `baseWordList` instead.
- **Database rules are published by hand.** After changing `firestore.rules`, remind the owner to publish it in the Firebase Console. The app must keep working until they do.
- **Never loosen the rule that hides future words** (`revealAt` in `firestore.rules`).
- Read Firestore lists in ascending document ID order. Descending order needs an extra index.
- `index.html` and `css/style.css` use Windows line endings (CRLF). Keep them, so that diffs stay small.

## Checks

Run this after any change to words, typing, letters or colours:

```bash
node tests/check-words.js
```

To run the game locally, then open http://localhost:8000:

```bash
python3 -m http.server
```

Try changes at phone width, with all three ways of typing. Never test against the live database.
