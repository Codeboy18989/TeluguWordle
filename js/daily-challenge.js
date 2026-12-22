/**
 * daily-challenge.js
 * Decides "today's word" (and hint) so every player gets the same puzzle.
 *
 * Source of truth, in order:
 *   1. Firestore document dailyWords/{YYYY-MM-DD} set by the admin
 *      ({ word?, hint?, revealAt, updatedAt })
 *   2. If there is no document (or Firestore can't be reached), a word picked
 *      from the built-in target list using the date as a seed. Every player
 *      computes the same pick, so the puzzle is still shared.
 *
 * "Today" is the player's LOCAL date, so the word changes at local midnight.
 */

const DailyChallenge = (function() {
    const COLLECTION = 'dailyWords';
    const DEFAULT_TIMEOUT_MS = 4000;
    // Earliest timezone on Earth is UTC+14. A day's word becomes readable when
    // that day starts there, so no player ever waits for "their" midnight.
    const EARLIEST_TZ_OFFSET_HOURS = 14;

    /**
     * Local calendar date as YYYY-MM-DD (not UTC, unlike toISOString()).
     * @param {Date} [date]
     */
    function getDateKey(date = new Date()) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    /** The date key for the day before the given key. */
    function previousDateKey(dateKey) {
        const [y, m, d] = dateKey.split('-').map(Number);
        return getDateKey(new Date(y, m - 1, d - 1));
    }

    /**
     * When a day's word may be read by players (start of that day in UTC+14).
     * Stored on each document and enforced by Firestore security rules, so
     * nobody can peek at future words.
     */
    function revealAtFor(dateKey) {
        const [y, m, d] = dateKey.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d) - EARLIEST_TZ_OFFSET_HOURS * 60 * 60 * 1000);
    }

    /** The date key for the day after the given key. */
    function nextDateKey(dateKey) {
        const [y, m, d] = dateKey.split('-').map(Number);
        return getDateKey(new Date(y, m - 1, d + 1));
    }

    // ------------------------------------------------------------------
    // When is a day's word live? Each player gets the word for their own
    // date, so a day lasts ~50 hours worldwide. These are the places the
    // admin cares about; the first one to reach a date sets the deadline
    // for scheduling it. Add e.g. 'Australia/Sydney' if players are there
    // (it would make the deadline earlier).
    // ------------------------------------------------------------------
    const PLAYER_ZONES = [
        { name: 'India', timeZone: 'Asia/Kolkata' },
        { name: 'UK', timeZone: 'Europe/London' },
        { name: 'US East', timeZone: 'America/New_York' },
        { name: 'US West', timeZone: 'America/Los_Angeles' }
    ];

    // Offset (ms) of a time zone from UTC at a given instant
    function zoneOffset(instant, timeZone) {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone, hourCycle: 'h23',
            year: 'numeric', month: 'numeric', day: 'numeric',
            hour: 'numeric', minute: 'numeric', second: 'numeric'
        }).formatToParts(new Date(instant));
        const get = type => Number(parts.find(p => p.type === type).value);
        const asUTC = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
        return asUTC - Math.floor(instant / 1000) * 1000;
    }

    /** The instant a date begins (local midnight) in a time zone. */
    function startOfDayIn(dateKey, timeZone) {
        const [y, m, d] = dateKey.split('-').map(Number);
        const midnightUTC = Date.UTC(y, m - 1, d);
        let instant = midnightUTC - zoneOffset(midnightUTC, timeZone);
        // Second pass in case a daylight-saving change falls in between
        instant = midnightUTC - zoneOffset(instant, timeZone);
        return new Date(instant);
    }

    /**
     * When a date's word is being played in PLAYER_ZONES.
     * @returns {{start: Date, end: Date, firstZone: object, starts: Array}}
     */
    function liveWindow(dateKey) {
        const next = nextDateKey(dateKey);
        const starts = PLAYER_ZONES.map(zone => ({ zone, start: startOfDayIn(dateKey, zone.timeZone) }))
            .sort((a, b) => a.start - b.start);
        const end = new Date(Math.max(...PLAYER_ZONES.map(zone => startOfDayIn(next, zone.timeZone).getTime())));
        return { start: starts[0].start, end, firstZone: starts[0].zone, starts };
    }

    /** Milliseconds until the player's next local midnight. */
    function msUntilNextDay(now = new Date()) {
        const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        return next - now;
    }

    function isUsableWord(word) {
        if (!word || typeof word !== 'string') return false;
        const units = TeluguUtils.splitTeluguWord(TeluguUtils.normalizeTeluguText(word)).length;
        return units >= 2 && units <= 5;
    }

    function withTimeout(promise, ms) {
        return Promise.race([
            promise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
        ]);
    }

    function firestoreAvailable() {
        return typeof FirebaseDB !== 'undefined' && FirebaseDB.isInitialized && FirebaseDB.isInitialized();
    }

    /**
     * Read the admin-set entry for a date, or null if none / unreachable.
     * @returns {Promise<{word?: string, hint?: string}|null>}
     */
    async function fetchEntry(dateKey, timeoutMs = DEFAULT_TIMEOUT_MS) {
        if (!firestoreAvailable()) return null;
        try {
            const doc = await withTimeout(
                FirebaseDB.collections.dailyWords().doc(dateKey).get(),
                timeoutMs
            );
            return doc.exists ? doc.data() : null;
        } catch (error) {
            console.warn('Daily word: could not read Firestore, using fallback word.', error.message || error);
            return null;
        }
    }

    /**
     * Extra answers the admin also accepts as correct (e.g. a synonym).
     * Only words with the same number of units as the answer can be typed
     * into the grid, so others are ignored.
     */
    function cleanAlsoAccept(list, answer) {
        if (!Array.isArray(list)) return [];
        const units = TeluguUtils.splitTeluguWord(answer).length;
        const seen = new Set([answer]);
        return list
            .filter(w => typeof w === 'string')
            .map(w => TeluguUtils.normalizeTeluguText(w.trim()))
            .filter(w => w && TeluguUtils.splitTeluguWord(w).length === units && !seen.has(w) && seen.add(w));
    }

    /**
     * Resolve the puzzle for a date (today by default).
     * @returns {Promise<{date: string, word: string, hint: string, alsoAccept: string[], source: string}>}
     */
    async function load({ date = getDateKey(), timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
        const entry = await fetchEntry(date, timeoutMs);
        const hint = entry && typeof entry.hint === 'string' ? entry.hint.trim() : '';
        const scheduled = entry && isUsableWord(entry.word);

        // An admin may set just a hint / extra answers for the automatic word
        const word = scheduled ? TeluguUtils.normalizeTeluguText(entry.word) : TeluguWordList.getWordOfDay(date);

        return {
            date,
            word,
            hint,
            alsoAccept: cleanAlsoAccept(entry && entry.alsoAccept, word),
            source: scheduled ? 'firestore' : 'auto'
        };
    }

    return {
        COLLECTION,
        getDateKey,
        previousDateKey,
        nextDateKey,
        revealAtFor,
        PLAYER_ZONES,
        startOfDayIn,
        liveWindow,
        msUntilNextDay,
        fetchEntry,
        cleanAlsoAccept,
        load
    };
})();

window.DailyChallenge = DailyChallenge;
