/**
 * analytics.js
 * Privacy-friendly player counts, stored as daily totals in Firestore:
 * stats/{YYYY-MM-DD} = { visitors: 12, returnD1: 5, played: 9, ... }
 *
 * No cookies, no IDs, nothing about who a player is: each device just adds
 * 1 to a few counters for its own date, at most once per counter per day.
 * The admin page turns these into daily players, return rate and shares.
 */

const WorduluStats = (function() {
    const SENT_KEY = 'wordulu_stats_sent';     // { date, keys: [...] }
    const VISITS_KEY = 'wordulu_visit_days';   // last 30 dates this device opened the game

    // Counters a device may add to (must match firestore.rules)
    const KEYS = ['visitors', 'newVisitors', 'returnD1', 'returnD7',
        'level_phone', 'level_native', 'level_learner',
        'played', 'won', 'lost', 'shared', 'coffee', 'channel'];

    function read(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
    }

    function write(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
    }

    function available() {
        return typeof FirebaseDB !== 'undefined' && FirebaseDB.isInitialized && FirebaseDB.isInitialized()
            && FirebaseDB.collections.stats && typeof firebase !== 'undefined';
    }

    /** Add 1 to each counter not yet counted today on this device. */
    function count(keys) {
        const date = DailyChallenge.getDateKey();
        let sent = read(SENT_KEY, {});
        if (sent.date !== date) sent = { date, keys: [] };
        const fresh = keys.filter(k => KEYS.includes(k) && !sent.keys.includes(k));
        if (!fresh.length || !available()) return;

        const update = {};
        fresh.forEach(k => { update[k] = firebase.firestore.FieldValue.increment(1); });
        sent.keys.push(...fresh);
        write(SENT_KEY, sent);
        FirebaseDB.collections.stats().doc(date).set(update, { merge: true })
            .catch(error => console.warn('Stats not saved:', error.message || error));
    }

    /** Once per page load: count today's visit. */
    function visit(level) {
        const today = DailyChallenge.getDateKey();
        const days = read(VISITS_KEY, []).filter(d => typeof d === 'string');
        const before = days.filter(d => d < today);
        const yesterday = DailyChallenge.previousDateKey(today);
        let weekAgo = today;
        for (let i = 0; i < 7; i++) weekAgo = DailyChallenge.previousDateKey(weekAgo);

        const keys = ['visitors', `level_${level}`];
        if (!days.length) keys.push('newVisitors');
        if (before.includes(yesterday)) keys.push('returnD1');
        if (before.some(d => d >= weekAgo)) keys.push('returnD7');
        count(keys);

        if (!days.includes(today)) days.push(today);
        write(VISITS_KEY, days.slice(-30));
    }

    return { count, visit, KEYS };
})();
