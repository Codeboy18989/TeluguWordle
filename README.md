# Wordulu - తెలుగు పదాల ఆట

Wordulu is a daily Telugu word game, inspired by Wordle and adapted for the Telugu script. This game is built with HTML, CSS, and vanilla JavaScript, focusing on proper handling of the Telugu script.

## Features

### Core Game Features

- **Word Guessing Game**: Players have 6 attempts to guess a Telugu word.
- **Flexible Word Length**: Supports Telugu words of 3-5 syllabic units, respecting the natural structure of Telugu words.
- **Color-coded Feedback**: 
  - Green: Letter is correct and in the correct position
  - Yellow: Letter is in the word but in the wrong position
  - Gray: Letter is not in the word
- **Telugu Script Support**: Full support for all 56 Telugu alphabet characters including vowels, consonants, and their combinations
- **On-screen Telugu Keyboard**: Virtual keyboard with intuitive layout for Telugu input
- **Local Storage**: Game state and statistics are saved in browser storage
- **Statistics Tracking**: Track games played, win percentage, and guess distribution
- **Daily Challenge**: One word per day, the same for every player, changing at local midnight. The admin schedules words and optional hints in Firestore; if nothing is scheduled, a word is picked from the date so it's still shared. Streaks count consecutive days
- **Typing levels**: *Native* uses the Telugu keyboard. *Learner* types in English letters (`amma` → అమ్మ, `samipam` → సమీపం). ృ can be typed as ru, ri or r (`adrushtam` → అదృష్టం). Capitals give the hard letters (T ట, D డ, N ణ, L ళ); on screen, tap ⇧ ట first. If a learner is close to a real word (vowel length, త/ట and so on), it is matched for them. *My phone's keyboard* puts a text box above the phone's own keyboard: Telugu typed with a Telugu keyboard (Gboard etc.) goes straight in, English letters are turned into Telugu, and the tiles show the word before Enter. The page shrinks to fit above the phone keyboard (`interactive-widget=resizes-content` on Android, a visualViewport fit on iOS). *My phone's keyboard* is the default; the two on-screen keyboards are one tap away (the అ తెలుగు / ABC / 📱 chips and keys) or in ⚙️
- **New-player practice**: first-time players solve a two-letter puzzle with a pointer on each key, then go straight to today's word. Tips appear one at a time during the first game, and buttons they don't need yet stay hidden
- **Hint ladder (💡)**: clues unlock one at a time, only when asked for: the day's admin clue (if any), then the first letter after 3 guesses, then the letters without vowel signs after 5. Opened clues stay under the title, and the result screen shows how many were used
- **Short how-to**: two lines plus a looping example of a real puzzle solved in two guesses (తలుపు → తెలుగు). Shown on the first visit and from the ? button, with the full rules under "More details"
- **Admin Panel** (`admin.html`): Google sign-in; only accounts in the Firestore `admins` collection can change words (enforced by `firestore.rules`). See `FIREBASE_SETUP.md`
  - **Word tracker** (`js/word-tracker.js`): one table for every past, live and coming word, edited in the row. Leaving a cell saves it, with Undo. Status (Live now, Ready, Needs a clue, Fix this, Automatic word, Finished) is worked out from the date and content. Finished words are locked, and changing a word people are playing asks first
  - **Live time zones**: a live day shows where it is being played (India, UK, US East, US West) and how long each has left. A date starts first in India, about 37 hours before it ends in the US West. Places are listed in `PLAYER_ZONES` in `js/daily-challenge.js`
  - **Moving words**: drag a day onto another, use the arrows, or click the date to pick a new one. Two planned days swap. A clue saved for an automatic word takes that word along
  - **Ideas and private notes**: words with no date yet, and notes only admins can read. Stored in the admin-only `tracker` collection, which needs the latest `firestore.rules`; without them the rest of the table still works
  - **Add many words**: paste or open a list (`word | also accept | clue`, optionally starting with a date). Each goes on the next empty day; days that already have something are never changed. Keep word files out of this public repo, they contain upcoming answers
- **Corner badge on yellow**: plain yellow means the letter is elsewhere in the word. Yellow with a small green corner badge means the main letter in that spot is right (the badge shows it) but its vowel sign, conjunct or ం is different. The first time it appears, a tip explains it
- **Sharing**: the result screen has *WhatsApp లో పంపండి* and *Share* buttons with a spoiler-free grid and a Telugu header (date, score, streak, clues used, link)
- **Filter coffee**: *ఇది నచ్చితే ఒక ఫిల్టర్ కాఫీ కానివ్వండి* on the result screen opens UPI (India) and Ko-fi (everywhere else). Set the links in `js/site-config.js`; it stays hidden until one is set
- **Player counts (privacy-friendly)**: each device adds 1 to a few daily totals in Firestore `stats/{date}` (players, new, came back, played, won, shared, coffee taps, typing level). No cookies, names or IDs. The admin page shows the last 14 days. Requires the `stats` rules in `firestore.rules` to be published
- **Yesterday's word**: returning players see yesterday's answer and clue once, on a card they can close
- **Pollu key**: the Consonants and Conjuncts tabs have a ◌్ key, so conjuncts like ర్గ can be typed as ర + ్ + గ

## Principles

- **The daily word is free, forever.** Charge for *more* (an archive, practice games, a kids' mode), never for the daily ritual
- **No ads yet.** Protect the habit first; ads can come later, if ever
- **Privacy first.** Count totals, never people

## Settings to fill in (`js/site-config.js`)

- `siteUrl`: the address in shared results. Change it when Wordulu gets its own domain (also add the domain under Firebase Console > Authentication > Settings > Authorized domains, so admin sign-in works there)
- `coffee.upiId`, `coffee.kofiUrl`: where filter coffee goes
- `whatsappChannelUrl`: the Wordulu WhatsApp channel

## Technical Details

### Script Handling

This implementation pays special attention to the unique challenges of working with Telugu script:

- **Character Handling**: Properly handles the 18 vowels and 38 consonants of Telugu
- **Conjunct Support**: Supports consonant-consonant conjuncts using zero-width joiners (ZWJ) and non-joiners (ZWNJ)
- **Syllabic Processing**: Correctly processes syllabic units rather than individual Unicode code points
- **Special Character Handling**: Proper treatment of anusvara (ం) and visarga (ః) as part of syllabic units
- **UTF-8 Encoding**: Uses proper UTF-8 encoding for Telugu characters

### Telugu Linguistic Implementation

The game handles Telugu words according to their natural syllabic structure:

- **Consonant-vowel combinations** (e.g., కా, కి, కు) are treated as single units
- **Independent vowels** (e.g., అ, ఆ, ఇ) form their own units
- **Consonants with virama** (e.g., క్) are single units
- **Consonant conjuncts** (e.g., క్ష) are treated as single units
- **Special characters**: Syllables with anusvara (ం) or visarga (ః) are treated as single units

### Architecture

The application follows a modular design pattern with clear separation of concerns:

- **HTML**: Structured semantic markup
- **CSS**: Responsive styling with mobile support
- **JavaScript**:
  - `telugu-utils.js`: Utilities for handling Telugu script
  - `word-list.js`: Dictionary of Telugu words
  - `daily-challenge.js`: Picks today's word/hint (Firestore, with a date-based fallback)
  - `storage.js`: Local storage management
  - `keyboard.js`: Telugu virtual keyboard (Native level)
  - `transliterate.js`: English letters → Telugu, with forgiving dictionary matching
  - `learner-input.js`: English-letter keyboard and preview (Learner level)
  - `phone-input.js`: Text box for the phone's own keyboard (My phone's keyboard level)
  - `yesterday.js`: Yesterday's answer card for returning players
  - `analytics.js`: Privacy-friendly daily player counts
  - `community.js`: Share buttons, filter coffee and the WhatsApp channel link
  - `site-config.js`: Links and the site address
  - `tour.js`: The practice puzzle and first-game tips
  - `onboarding.js`: Typing levels, the how-to with its example animation, settings
  - `game.js`: Core game logic
  - `main.js`: Application entry point

## Installation and Setup

### Prerequisites

- Modern web browser (Chrome, Firefox, Safari, Edge)
- Web server (optional, for local development)

### Local Development Setup

1. Clone the repository:
   ```
   git clone https://github.com/yourusername/telugu-wordle.git
   cd telugu-wordle
   ```

2. Serve the directory with a local web server:
   - Using Python:
     ```
     python -m http.server
     ```
   - Using Node.js:
     ```
     npx serve
     ```

3. Open in your browser:
   ```
   http://localhost:8000/
   ```

### Deployment

The application can be deployed on any static web hosting service:

1. Upload all files to your web server
2. Ensure proper MIME types are configured for UTF-8 encoding
3. For better offline capabilities, consider setting up a service worker

## Checking words and letters

Run this after changing the word lists or the Telugu letter code:

```bash
node tests/check-words.js
```

It checks that every word uses only Telugu characters, that every daily answer splits into 2-5 whole letters (no tile that is just a ్), that the letter splitter agrees with the Unicode rules, and that English-letter typing still gives the right Telugu.

## Telugu Word List Management

The game comes with a pre-built set of Telugu words. To modify or extend the word list:

1. Open `js/word-list.js`
2. Add new words to the `mainWordList` array for valid guesses
3. Add new words to the `targetWordList` array for possible solutions

Note: When adding words, ensure they are semantically 5 "units" in Telugu, where a unit can be a consonant-vowel combination, an independent vowel, or a consonant with virama.

## Browser Compatibility

- Tested on modern browsers (Chrome, Firefox, Safari, Edge)
- Responsive design works on mobile and desktop
- Requires localStorage support

## Known Limitations

- Limited word corpus in the initial version
- Basic handling of complex Telugu conjuncts

## Future Enhancements

- After the game, show where the word appears in a song (needs a song per day to be curated)
- Expanded word dictionary
- Theme customization
- More sophisticated Telugu script handling for rare conjuncts
- Advanced statistics and sharing capabilities

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Acknowledgements

- Original Wordle game by Josh Wardle
- Noto Sans Telugu font by Google Fonts
- Telugu language resources and dictionaries