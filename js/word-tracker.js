/**
 * word-tracker.js
 * The admin page's word table: every past, live and coming word in one place,
 * edited in the row.
 *
 * Data (Firestore):
 *   dailyWords/{YYYY-MM-DD}    what players get: { word?, hint?, alsoAccept?, revealAt, ... }
 *   tracker/note-{YYYY-MM-DD}  { note }  admin-only. Kept apart from dailyWords
 *                              because players can read a day once it is live.
 *   tracker/idea-{id}          { word?, hint?, alsoAccept?, note? }  words with no date yet
 *   stats/{YYYY-MM-DD}         daily totals, for the "Solved" column
 *
 * A row is addressed by a key: "day:2026-12-24" or "idea:abc123".
 */

const WordTracker = (function() {
    const FIELDS = ['word', 'hint', 'alsoAccept', 'note'];
    const HISTORY_DAYS = 365;     // how far back repeats are looked for
    const PAGE_DAYS = 30;         // "Show more" adds this many days
    const SPARE_DAYS = 7;         // empty days shown after the last planned one
    const MAX_CLUE = 300;         // same limit as firestore.rules

    const GROUPS = [
        ['live', 'Live now'],
        ['upcoming', 'Coming up'],
        ['idea', 'Ideas, no date yet'],
        ['done', 'Finished']
    ];
    const VIEWS = {
        all: ['All', () => true],
        attention: ['Needs attention', key => needsAttention(key)],
        upcoming: ['Coming up', key => stateOf(key) === 'upcoming'],
        idea: ['Ideas', key => stateOf(key) === 'idea'],
        done: ['Finished', key => stateOf(key) === 'done']
    };

    const $ = id => document.getElementById(id);
    const adminZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

    // What is saved in Firestore, as last read or written
    let days = new Map();         // dateKey -> { word, hint, alsoAccept }
    let notes = new Map();        // dateKey -> text
    let ideas = new Map();        // id -> { word, hint, alsoAccept, note }
    let stats = new Map();        // dateKey -> totals
    let privateReady = false;     // may we use the tracker collection (rules published)?
    let statsReady = false;

    // What is on screen
    let uid = '';
    let view = 'all';
    let pastDays = 14;
    let futureDays = 14;
    let collapsed = new Set();
    let openCards = new Set();    // phone cards showing every field
    let drafts = new Map();       // "key|field" -> typed text that isn't saved
    let errors = new Map();       // "key|field" -> why it wasn't saved
    let ask = null;               // the question shown under a live row
    let history = [];             // for Undo
    let pendingSaves = 0;
    let saveQueue = Promise.resolve();
    let loadedAt = 0;
    let shownStates = '';
    let dragKey = null;
    let pressing = false;         // a finger or mouse button is down
    let composing = false;        // a Telugu keyboard is part-way through a letter
    let renderWaiting = false;
    let drawing = false;          // removing a focused cell looks like leaving it
    let timer = null;

    // ------------------------------------------------------------------
    // Dates and time zones
    // ------------------------------------------------------------------
    const today = () => DailyChallenge.getDateKey();

    function toDate(dateKey) {
        const [y, m, d] = dateKey.split('-').map(Number);
        return new Date(y, m - 1, d);
    }

    function addDays(dateKey, count) {
        const date = toDate(dateKey);
        date.setDate(date.getDate() + count);
        return DailyChallenge.getDateKey(date);
    }

    /** "Thu, Dec 24" (with the year when it isn't this one) */
    function shortDate(dateKey) {
        const date = toDate(dateKey);
        const format = { weekday: 'short', day: 'numeric', month: 'short' };
        if (Math.abs(date - Date.now()) > 300 * 86400000) format.year = 'numeric';
        return date.toLocaleDateString(undefined, format);
    }

    /** "1:30 PM", "midnight", or "Wed 1:30 PM" when that isn't today, in the admin's time */
    function clock(date) {
        const hoursAway = (date - Date.now()) / 3600000;
        if (date.getHours() + date.getMinutes() === 0 && hoursAway > 0 && hoursAway <= 24) return 'midnight';
        const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        return DailyChallenge.getDateKey(date) === today()
            ? time : `${date.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`;
    }

    /** "2 days 3 hr" / "5 hr 12 min" / "8 min" */
    function duration(ms) {
        const minutes = Math.max(0, Math.ceil(ms / 60000));
        const d = Math.floor(minutes / 1440);
        const h = Math.floor((minutes % 1440) / 60);
        const m = minutes % 60;
        if (d) return `${d} day${d > 1 ? 's' : ''}${h ? ` ${h} hr` : ''}`;
        if (h) return `${h} hr${m ? ` ${m} min` : ''}`;
        return `${m} min`;
    }

    /** A zone's short name, e.g. IST, GMT, EST. Each is only known to its own locale. */
    function zoneAbbreviation(timeZone, date = new Date()) {
        for (const locale of ['en-US', 'en-IN', 'en-GB', 'en-AU']) {
            const part = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' })
                .formatToParts(date).find(p => p.type === 'timeZoneName');
            if (part && !/[+\-\d]/.test(part.value)) return part.value;
        }
        return '';
    }

    /** Where a date is being played: each place's own day starts and ends at its midnight. */
    function zoneTimes(dateKey, now = Date.now()) {
        const next = DailyChallenge.nextDateKey(dateKey);
        return DailyChallenge.liveWindow(dateKey).starts.map(({ zone, start }) => {
            const end = DailyChallenge.startOfDayIn(next, zone.timeZone);
            const state = now < start.getTime() ? 'waiting' : now < end.getTime() ? 'playing' : 'over';
            return { name: zone.name, abbreviation: zoneAbbreviation(zone.timeZone, start), start, end, state };
        });
    }

    // ------------------------------------------------------------------
    // Rows
    // ------------------------------------------------------------------
    const dayKey = dateKey => `day:${dateKey}`;
    const dateOf = key => key.startsWith('day:') ? key.slice(4) : '';
    const blank = () => ({ word: '', hint: '', alsoAccept: [], note: '' });
    const hasPuzzle = row => !!(row.word || row.hint || row.alsoAccept.length);
    const unitsOf = word => TeluguUtils.splitTeluguWord(TeluguUtils.normalizeTeluguText(word));

    /** 'live' (someone is playing it), 'upcoming', 'done', or 'idea' (no date) */
    function stateOf(key, now = Date.now()) {
        const dateKey = dateOf(key);
        if (!dateKey) return 'idea';
        const win = DailyChallenge.liveWindow(dateKey);
        return now < win.start.getTime() ? 'upcoming' : now < win.end.getTime() ? 'live' : 'done';
    }

    /** A copy of what is saved for a row */
    function get(key) {
        const dateKey = dateOf(key);
        const saved = dateKey ? days.get(dateKey) : ideas.get(key.slice(5));
        const row = Object.assign(blank(), saved);
        if (dateKey) row.note = notes.get(dateKey) || '';
        row.alsoAccept = [...row.alsoAccept];
        return row;
    }

    /** The word players get: the chosen one, or the date's automatic word */
    function answerOf(key, row = get(key)) {
        return row.word || (dateOf(key) ? TeluguWordList.getWordOfDay(dateOf(key)) : '');
    }

    function rowName(key) {
        return dateOf(key) ? shortDate(dateOf(key)) : (get(key).word || 'this idea');
    }

    function clueGivesAway(clue, words) {
        const text = TeluguUtils.normalizeTeluguText(clue);
        return words.filter(Boolean).some(word => text.includes(TeluguUtils.normalizeTeluguText(word)));
    }

    /** Things to fix before a word goes live */
    function problemsOf(key) {
        if (stateOf(key) === 'done') return [];
        const row = get(key);
        const answer = answerOf(key, row);
        const problems = [];
        if (!answer) return problems;

        const length = unitsOf(answer).length;
        if (length < 2 || length > 5) problems.push(`${answer} has ${length} letters. Words need 2 to 5.`);
        if (row.hint && clueGivesAway(row.hint, [answer, ...row.alsoAccept])) problems.push('The clue gives the answer away.');
        row.alsoAccept.filter(word => unitsOf(word).length !== length).forEach(word =>
            problems.push(`${word} has ${unitsOf(word).length} letters, so it can't fit a ${length}-letter grid.`));
        if (row.word) {
            const repeat = [...days].find(([date, day]) => day.word === row.word && dayKey(date) !== key);
            if (repeat) problems.push(`Same word as ${shortDate(repeat[0])}.`);
            else if ([...ideas].some(([id, idea]) => idea.word === row.word && `idea:${id}` !== key)) problems.push('This word is also in Ideas.');
        }
        return problems;
    }

    /** @returns {[string, string]} style and label. Always worked out, never set by hand. */
    function statusOf(key) {
        const state = stateOf(key);
        const row = get(key);
        if (state === 'done') return ['done', 'Finished'];
        if (state === 'live') return ['live', 'Live now'];
        if (problemsOf(key).length) return ['fix', 'Fix this'];
        if (state === 'idea') return ['idea', 'Idea'];
        if (!row.word) return hasPuzzle(row) ? ['auto', 'Automatic word'] : ['auto', 'Empty: automatic'];
        return row.hint ? ['ready', 'Ready'] : ['clue', 'Needs a clue'];
    }

    const plannedDates = () => [...days].filter(([date, day]) => date >= today() && hasPuzzle(Object.assign(blank(), day))).map(([date]) => date).sort();

    function needsAttention(key) {
        const status = statusOf(key)[0];
        if (!dateOf(key)) return false;
        if (status === 'fix' || status === 'clue' || (status === 'live' && problemsOf(key).length)) return true;
        // An empty day counts when it is a gap in the plan, or close
        if (status !== 'auto' || get(key).hint) return false;
        const planned = plannedDates();
        return dateOf(key) < (planned[planned.length - 1] || '') || dateOf(key) <= addDays(today(), SPARE_DAYS);
    }

    function allKeys() {
        const planned = plannedDates();
        const last = planned[planned.length - 1] || today();
        // A day by day list, but one word pinned months ahead shouldn't add months of empty rows
        let end = addDays(today(), futureDays);
        const reach = addDays(last, SPARE_DAYS);
        if (reach > end && last <= addDays(today(), Math.max(90, futureDays))) end = reach;
        const keys = [];
        for (let date = addDays(today(), -pastDays); date <= end; date = DailyChallenge.nextDateKey(date)) keys.push(dayKey(date));
        planned.filter(date => date > end).forEach(date => keys.push(dayKey(date)));
        ideas.forEach((idea, id) => keys.push(`idea:${id}`));
        return keys;
    }

    function nextEmptyDay() {
        let date = today();
        while (stateOf(dayKey(date)) !== 'upcoming' || days.has(date)) date = DailyChallenge.nextDateKey(date);
        return date;
    }

    // ------------------------------------------------------------------
    // Reading and saving
    // ------------------------------------------------------------------
    const dayDoc = dateKey => FirebaseDB.collections.dailyWords().doc(dateKey);
    const privateDoc = id => FirebaseDB.collections.tracker().doc(id);

    function describeError(error) {
        if (error && error.code === 'permission-denied') {
            return 'Permission denied. Publish the latest firestore.rules, and check your account is in the "admins" collection.';
        }
        return (error && error.message) || String(error);
    }

    function cleanDay(data) {
        return { word: data.word || '', hint: data.hint || '', alsoAccept: Array.isArray(data.alsoAccept) ? data.alsoAccept : [] };
    }

    function cleanIdea(data) {
        return Object.assign(cleanDay(data), { note: data.note || '' });
    }

    /**
     * Documents named by date, oldest first. Only ever ask Firestore for
     * ascending dates: newest-first by document ID needs a hand-made index.
     */
    async function fetchFrom(collection, dateKey) {
        const snapshot = await collection
            .orderBy(firebase.firestore.FieldPath.documentId())
            .startAt(dateKey)
            .get();
        const found = new Map();
        snapshot.forEach(doc => found.set(doc.id, doc.data()));
        return found;
    }

    async function loadStats() {
        try {
            stats = await fetchFrom(FirebaseDB.collections.stats(), addDays(today(), -pastDays));
            statsReady = true;
        } catch (error) {
            console.warn('Player totals are not available:', error.message || error);
            statsReady = false;
        }
    }

    async function loadPrivate() {
        try {
            const snapshot = await FirebaseDB.collections.tracker().get();
            const drafted = [...ideas].filter(([, idea]) => !hasPuzzle(idea) && !idea.note);
            notes = new Map();
            ideas = new Map();
            snapshot.forEach(doc => {
                if (doc.id.startsWith('note-')) notes.set(doc.id.slice(5), doc.data().note || '');
                if (doc.id.startsWith('idea-')) ideas.set(doc.id.slice(5), cleanIdea(doc.data()));
            });
            drafted.forEach(([id, idea]) => ideas.has(id) || ideas.set(id, idea));
            privateReady = true;
        } catch (error) {
            console.warn('Ideas and notes are not available:', error.message || error);
            privateReady = false;
        }
    }

    async function load() {
        try {
            const [found] = await Promise.all([
                fetchFrom(FirebaseDB.collections.dailyWords(), addDays(today(), -HISTORY_DAYS)),
                loadStats(),
                loadPrivate()
            ]);
            days = new Map([...found].map(([date, data]) => [date, cleanDay(data)]));
            loadedAt = Date.now();
            $('tracker-error').hidden = true;
            render();
        } catch (error) {
            console.error('Could not load the words:', error);
            $('tracker-error').hidden = false;
            $('tracker-error-text').textContent = `The words could not be loaded. ${describeError(error)}`;
        }
    }

    /** Re-read one row, so an edit made on another device isn't overwritten */
    async function readFresh(key) {
        const dateKey = dateOf(key);
        if (!dateKey) {
            const doc = await privateDoc(`idea-${key.slice(5)}`).get();
            if (doc.exists) ideas.set(key.slice(5), cleanIdea(doc.data()));
            return;
        }
        const [day, note] = await Promise.all([
            dayDoc(dateKey).get(),
            privateReady ? privateDoc(`note-${dateKey}`).get() : null
        ]);
        if (day.exists) days.set(dateKey, cleanDay(day.data())); else days.delete(dateKey);
        if (note) { if (note.exists) notes.set(dateKey, note.data().note || ''); else notes.delete(dateKey); }
    }

    function contentOf(row) {
        const data = {};
        if (row.word) data.word = row.word;
        if (row.hint) data.hint = row.hint;
        if (row.alsoAccept.length) data.alsoAccept = row.alsoAccept;
        return data;
    }

    const same = (a, b, fields) => JSON.stringify(fields.map(f => a[f])) === JSON.stringify(fields.map(f => b[f]));

    function addToBatch(batch, key, before, after) {
        const stamp = { updatedAt: firebase.firestore.FieldValue.serverTimestamp(), updatedBy: uid };
        const dateKey = dateOf(key);
        if (!dateKey) {
            const doc = privateDoc(`idea-${key.slice(5)}`);
            if (hasPuzzle(after) || after.note) batch.set(doc, Object.assign(contentOf(after), after.note ? { note: after.note } : {}, stamp));
            else batch.delete(doc);
            return;
        }
        if (!same(before, after, ['word', 'hint', 'alsoAccept'])) {
            if (hasPuzzle(after)) {
                batch.set(dayDoc(dateKey), Object.assign(contentOf(after), stamp, {
                    revealAt: firebase.firestore.Timestamp.fromDate(DailyChallenge.revealAtFor(dateKey))
                }));
            } else {
                batch.delete(dayDoc(dateKey));
            }
        }
        if (privateReady && before.note !== after.note) {
            const doc = privateDoc(`note-${dateKey}`);
            if (after.note) batch.set(doc, Object.assign({ note: after.note }, stamp)); else batch.delete(doc);
        }
    }

    function keep(key, row) {
        const dateKey = dateOf(key);
        if (!dateKey) {
            if (hasPuzzle(row) || row.note) ideas.set(key.slice(5), row); else ideas.delete(key.slice(5));
            return;
        }
        if (hasPuzzle(row)) days.set(dateKey, cleanDay(row)); else days.delete(dateKey);
        if (row.note) notes.set(dateKey, row.note); else notes.delete(dateKey);
    }

    /**
     * Save a change to one or more rows, all or nothing, one save at a time.
     * @param {string} label  what to tell the admin, e.g. "Saved the clue for Thu, Dec 24."
     * @param {string[]} keys  the rows it touches
     * @param {function(Object): Object} change  gets the rows as saved right now, returns
     *        the new ones. Throw an Error to stop with a message.
     * @returns {Promise<boolean>} whether it was saved
     */
    function commit(label, keys, change, { undoing = false } = {}) {
        const run = async () => {
            pendingSaves++;
            toast('Saving...');
            try {
                await Promise.all(keys.map(readFresh));
                const before = Object.fromEntries(keys.map(key => [key, get(key)]));
                const after = change(before);
                const batch = FirebaseDB.db.batch();
                keys.forEach(key => addToBatch(batch, key, before[key], after[key]));
                await batch.commit();
                keys.forEach(key => keep(key, after[key]));
                if (!undoing) {
                    history.push({ label, before, states: Object.fromEntries(keys.map(key => [key, stateOf(key)])) });
                    if (history.length > 50) history.shift();
                }
                toast(label);
                return true;
            } catch (error) {
                console.error('Not saved:', error);
                toast(`Not saved. ${describeError(error)}`, true);
                return false;
            } finally {
                pendingSaves--;
            }
        };
        const result = saveQueue.then(run);
        saveQueue = result;
        return result;
    }

    async function undo() {
        const last = history.pop();
        if (!last) return;
        const moved = Object.keys(last.before).find(key => stateOf(key) !== last.states[key]);
        if (moved) {
            toast(`Can't undo that any more: ${rowName(moved)} has gone live or finished since.`, true);
            return;
        }
        const keys = Object.keys(last.before);
        const done = await commit('Undone.', keys, () => last.before, { undoing: true });
        if (!done) history.push(last);
        keys.forEach(key => forgetDrafts(key));
        render();
    }

    // ------------------------------------------------------------------
    // Editing a cell
    // ------------------------------------------------------------------
    const cellId = (key, field) => `${key}|${field}`;
    const savedText = (row, field) => field === 'alsoAccept' ? row.alsoAccept.join(', ') : row[field];

    function forgetDrafts(key) {
        FIELDS.forEach(field => { drafts.delete(cellId(key, field)); errors.delete(cellId(key, field)); });
    }

    /** Turn typed text into a value, or say why it can't be saved */
    function parseCell(key, field, text) {
        const clean = text.replace(/\s*\n\s*/g, ' ').trim();
        if (field === 'note') return { value: clean };
        if (field === 'hint') {
            return clean.length > MAX_CLUE ? { error: `Not saved: ${clean.length} characters, the limit is ${MAX_CLUE}.` } : { value: clean };
        }
        if (field === 'word') {
            if (!clean) return { value: '' };
            const result = checkWord(clean);
            return result.error ? { error: `Not saved: ${result.error}` } : { value: result.word };
        }
        const answer = answerOf(key);
        const words = [];
        for (const raw of clean.split(/[,،]+/).map(part => part.trim()).filter(Boolean)) {
            const word = TeluguUtils.normalizeTeluguText(raw);
            if (!TeluguUtils.isTeluguWord(word)) return { error: `Not saved: "${raw}" isn't one Telugu word. Put commas between words.` };
            if (word !== answer && !words.includes(word)) words.push(word);
        }
        return { value: words };
    }

    /** It needn't be in the dictionary: the game accepts each day's answer on its day */
    function checkWord(raw) {
        const word = TeluguUtils.normalizeTeluguText(raw.trim());
        if (!TeluguUtils.isTeluguWord(word)) return { error: `"${raw}" isn't a Telugu word. Type it in Telugu.` };
        const units = unitsOf(word).length;
        if (units < 2 || units > 5) return { error: `${word} has ${units} letters. Words need 2 to 5.` };
        return { word, units };
    }

    async function editCell(key, field, text) {
        const id = cellId(key, field);
        const row = get(key);
        const { value, error } = parseCell(key, field, text);
        ask = null;
        if (error) {
            errors.set(id, error);
            render();
            return;
        }
        errors.delete(id);
        const next = Object.assign({}, row, { [field]: value });
        if (same(row, next, FIELDS)) {
            drafts.delete(id);
            render();
            return;
        }

        // People are playing this word: check before changing it under them
        if (stateOf(key) === 'live') {
            const now = answerOf(key, row);
            const then = answerOf(key, next);
            let question = '';
            if (now !== then) {
                question = `People are playing ${now} right now. Anyone who has started keeps it, and everyone else gets ${then}.`;
            } else if (field === 'hint' && clueGivesAway(value, [now, ...row.alsoAccept])) {
                question = `This clue contains the answer, ${now}, and people are playing now.`;
            }
            if (question) {
                ask = { key, field, value, text, question };
                render();
                return;
            }
        }
        await saveCell(key, field, value, text);
    }

    async function saveCell(key, field, value, text) {
        const what = { word: 'word', hint: 'clue', alsoAccept: 'synonyms', note: 'note' }[field];
        const live = stateOf(key) === 'live' && field !== 'note';
        const label = `Saved the ${what} for ${rowName(key)}.` + (live ? ' Players see it when they open or refresh the game.' : '');
        const saved = await commit(label, [key], before => {
            if (stateOf(key) === 'done' && field !== 'note') throw new Error(`${rowName(key)} has finished everywhere, so it is locked.`);
            return { [key]: Object.assign({}, before[key], { [field]: value }) };
        });
        // Keep anything typed since
        const id = cellId(key, field);
        if (saved && drafts.get(id) === text) drafts.delete(id);
        render();
    }

    // ------------------------------------------------------------------
    // Moving words
    // ------------------------------------------------------------------

    /**
     * A row ready to leave its date. A clue saved without a word belongs to
     * that date's automatic word, so the word has to travel with it.
     */
    function portable(key, row) {
        return !row.word && hasPuzzle(row) ? Object.assign({}, row, { word: answerOf(key, row) }) : row;
    }

    async function swap(a, b, label) {
        if (a === b) return;
        const saved = await commit(label, [a, b], before => {
            [a, b].forEach(key => {
                if (!['upcoming', 'idea'].includes(stateOf(key))) throw new Error(`${rowName(key)} is live or finished, so it can't be moved.`);
            });
            return { [a]: portable(b, before[b]), [b]: portable(a, before[a]) };
        });
        if (saved) { forgetDrafts(a); forgetDrafts(b); }
        render();
    }

    function moveToDate(key, dateKey) {
        const target = dayKey(dateKey);
        if (stateOf(target) !== 'upcoming') {
            toast(`${shortDate(dateKey)} has already started somewhere. Pick a later day.`, true);
            return;
        }
        if (dateKey > addDays(today(), HISTORY_DAYS)) { toast('Pick a day within the next year.', true); return; }
        const taken = hasPuzzle(get(target));
        const name = answerOf(key) || 'It';
        swap(key, target, taken
            ? (dateOf(key) ? `Swapped ${rowName(key)} and ${shortDate(dateKey)}.` : `${name} is on ${shortDate(dateKey)}. The word that was there is in Ideas.`)
            : `${name} moved to ${shortDate(dateKey)}.`);
    }

    const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

    function runAction(action, key) {
        const dateKey = dateOf(key);
        if (action === 'earlier' || action === 'later') moveToDate(key, addDays(dateKey, action === 'later' ? 1 : -1));
        if (action === 'schedule') moveToDate(key, nextEmptyDay());
        if (action === 'to-ideas') swap(key, `idea:${newId()}`, `${answerOf(key)} moved to Ideas. ${shortDate(dateKey)} is empty again.`);
        if (action === 'clear' || action === 'delete') {
            const label = action === 'clear' ? `Cleared ${shortDate(dateKey)}. Players get the automatic word.` : `Deleted ${rowName(key)}.`;
            commit(label, [key], before => {
                if (dateKey && stateOf(key) !== 'upcoming') throw new Error(`${rowName(key)} has started, so it can't be cleared.`);
                return { [key]: blank() };
            }).then(saved => { if (saved) forgetDrafts(key); render(); });
        }
        if (action === 'more') {
            if (openCards.has(key)) openCards.delete(key); else openCards.add(key);
            render();
        }
        if (action === 'yes') { const { field, value, text } = ask; ask = null; saveCell(key, field, value, text); }
        if (action === 'no') { drafts.delete(cellId(key, ask.field)); ask = null; render(); }
    }

    // ------------------------------------------------------------------
    // Drawing
    // ------------------------------------------------------------------
    function el(tag, props = {}, ...children) {
        const node = document.createElement(tag);
        Object.entries(props).forEach(([name, value]) => {
            if (value === undefined || value === false) return;
            if (name === 'class') node.className = value;
            else if (name.startsWith('data-') || name.startsWith('aria-') || name === 'role') node.setAttribute(name, value);
            else node[name] = value;
        });
        node.append(...children.filter(child => child !== null && child !== undefined && child !== ''));
        return node;
    }

    const columns = () => privateReady ? 9 : 8;

    function editable(key, field, label, placeholder) {
        const id = cellId(key, field);
        const row = get(key);
        const saved = savedText(row, field);
        const td = el('td', { class: `cell-${field}`, 'data-label': label });
        if (stateOf(key) === 'done' && field !== 'note') {
            const text = field === 'word' ? answerOf(key) : saved;
            td.append(el('div', { class: `read-only${field === 'word' && !row.word ? ' automatic' : ''}` }, text));
            if (!text) td.classList.add('nothing');
            return td;
        }
        const value = drafts.has(id) ? drafts.get(id) : saved;
        if (!value) td.classList.add('nothing');
        const input = el('textarea', { id, rows: 1, value, placeholder, 'data-field': field, 'aria-label': `${label}, ${rowName(key)}`, spellcheck: false });
        if (errors.has(id)) input.setAttribute('aria-invalid', 'true');
        td.append(input);
        if (errors.has(id)) td.append(el('div', { class: 'problem' }, errors.get(id)));
        return td;
    }

    function dayCell(key, firstUpcoming) {
        const dateKey = dateOf(key);
        const state = stateOf(key);
        const td = el('td', { class: 'cell-day' });
        const movable = state === 'upcoming' || state === 'idea';
        if (movable) td.append(el('span', { class: 'grip', draggable: true, title: 'Drag onto another day to swap', 'aria-hidden': 'true' }, '⠿'));

        const text = el('div', { class: 'day-text' });
        if (movable) {
            // The date itself is editable: picking another day moves the word there
            const picker = el('input', { type: 'date', class: 'date-picker', tabIndex: -1, value: dateKey, 'aria-label': `Move ${rowName(key)} to a date` });
            picker.min = addDays(today(), 1);
            picker.max = addDays(today(), HISTORY_DAYS);
            text.append(el('button', { type: 'button', class: 'date-button', 'data-action': 'pick-date', title: 'Move to another date' },
                dateKey ? shortDate(dateKey) : 'Pick a date'), picker);
        } else {
            text.append(el('span', {}, shortDate(dateKey)));
        }
        const near = { [today()]: 'Today', [addDays(today(), 1)]: 'Tomorrow', [addDays(today(), -1)]: 'Yesterday' }[dateKey];
        const opens = key === firstUpcoming ? `live in ${duration(DailyChallenge.liveWindow(dateKey).start - Date.now())}` : '';
        const small = [near, opens].filter(Boolean).join(', ');
        if (small) text.append(el('small', {}, small.charAt(0).toUpperCase() + small.slice(1)));
        td.append(text);
        return td;
    }

    function solvedCell(key) {
        const day = stats.get(dateOf(key));
        const td = el('td', { class: 'cell-solved', 'data-label': 'Solved' });
        if (!day || !day.played) { td.classList.add('nothing'); return td; }
        const won = day.won || 0;
        const fill = el('i');
        fill.style.width = `${Math.min(100, Math.round(won / day.played * 100))}%`;
        td.append(el('div', {}, `${won} of ${day.played}`), el('div', { class: 'solved-bar' }, fill));
        return td;
    }

    function actionsCell(key) {
        const state = stateOf(key);
        const row = get(key);
        const td = el('td', { class: 'cell-actions' });
        const add = (action, text, label) => td.append(el('button', { type: 'button', 'data-action': action, 'aria-label': label, title: label }, text), ' ');
        if (state === 'upcoming') {
            if (stateOf(dayKey(addDays(dateOf(key), -1))) === 'upcoming') add('earlier', '↑', 'Swap with the day before');
            add('later', '↓', 'Swap with the day after');
            if (hasPuzzle(row)) { if (privateReady) add('to-ideas', 'To ideas'); else add('clear', 'Clear'); }
        }
        if (state === 'idea') {
            if (row.word) add('schedule', 'Schedule', 'Put it on the next empty day');
            add('delete', 'Delete');
        }
        return td;
    }

    function zoneRow(key) {
        const zones = zoneTimes(dateOf(key));
        const playing = zones.filter(zone => zone.state === 'playing');
        const box = el('div', { class: 'zones' }, el('b', { class: 'zones-title' },
            playing.length ? `Live in ${playing.length} of ${zones.length} time zones` : 'Between time zones'));
        zones.forEach(zone => {
            const when = zone.state === 'playing' ? `${duration(zone.end - Date.now())} left, until ${clock(zone.end)}`
                : zone.state === 'waiting' ? `Starts in ${duration(zone.start - Date.now())}, ${clock(zone.start)}`
                : 'Finished';
            box.append(el('div', { class: `zone ${zone.state}` },
                el('b', {}, zone.name, zone.abbreviation ? ` ${zone.abbreviation}` : ''), el('span', {}, when)));
        });
        // The date and status cells above reach down beside this row
        return el('tr', { class: 'zone-row', 'data-key': key }, el('td', { colSpan: columns() - 2 }, box));
    }

    function askRow(key) {
        const keepText = ask.field === 'word' ? `Keep ${answerOf(key)}` : 'Keep the old clue';
        return el('tr', { class: 'ask-row', 'data-key': key }, el('td', { colSpan: columns() },
            el('p', {}, ask.question),
            el('button', { type: 'button', class: 'main-button', 'data-action': 'yes' }, ask.field === 'word' ? `Change to ${ask.value || 'the automatic word'}` : 'Save it anyway'), ' ',
            el('button', { type: 'button', 'data-action': 'no' }, keepText)));
    }

    function drawRow(key, firstUpcoming) {
        const row = get(key);
        const [style, label] = statusOf(key);
        const answer = answerOf(key, row);
        const live = stateOf(key) === 'live';
        const tr = el('tr', { class: `word-row${live ? ' with-zones' : ''}${openCards.has(key) ? ' open' : ''}`, 'data-key': key });
        const count = answer ? unitsOf(answer) : [];
        const day = dayCell(key, firstUpcoming);
        const status = el('td', { class: `cell-status status-${style}` }, label);
        // A live day and its time zones read as one block
        if (live) day.rowSpan = status.rowSpan = 2;

        const clue = editable(key, 'hint', 'Clue', 'Add a clue');
        problemsOf(key).forEach(problem => clue.append(el('div', { class: 'problem' }, problem)));

        tr.append(
            day,
            status,
            editable(key, 'word', 'Word', dateOf(key) ? answerOf(key, blank()) : 'Add a word'),
            el('td', { class: 'cell-letters', 'data-label': 'Letters', title: count.join(' · ') }, count.length ? String(count.length) : ''),
            clue,
            editable(key, 'alsoAccept', 'Also accept', 'Synonyms')
        );
        if (privateReady) tr.append(editable(key, 'note', 'My notes', 'Private note'));
        tr.append(solvedCell(key), actionsCell(key));
        if (stateOf(key) !== 'done') {
            tr.append(el('td', { class: 'cell-more' }, el('button', { type: 'button', 'data-action': 'more', 'aria-expanded': String(openCards.has(key)) },
                openCards.has(key) ? 'Less' : 'More')));
        }
        const rows = [tr];
        if (live) rows.push(zoneRow(key));
        if (ask && ask.key === key) rows.push(askRow(key));
        return rows;
    }

    function matchesSearch(key, query) {
        if (!query) return true;
        const row = get(key);
        const text = [answerOf(key, row), row.hint, row.alsoAccept.join(' '), row.note, dateOf(key), dateOf(key) && shortDate(dateOf(key))].join(' ');
        return text.toLowerCase().includes(query);
    }

    const statesNow = () => today() + allKeys().filter(key => dateOf(key)).map(key => stateOf(key)[0]).join('');

    function render() {
        if (!loadedAt) return;
        // Replacing the rows mid-tap, mid-drag or mid-letter would lose it
        if (pressing || composing || dragKey) { renderWaiting = true; return; }
        renderWaiting = false;
        // Typing carries on across a redraw
        const active = document.activeElement;
        const focus = active && active.dataset && active.dataset.field
            ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;

        shownStates = statesNow();
        const query = $('tracker-search').value.trim().toLowerCase();
        const keys = allKeys();
        const firstUpcoming = keys.find(key => stateOf(key) === 'upcoming');
        const shown = keys.filter(key => (VIEWS[view][1](key) && matchesSearch(key, query)) || (focus && focus.id.startsWith(`${key}|`)));
        const table = $('tracker-table');
        table.classList.toggle('no-notes', !privateReady);
        const body = $('tracker-rows');
        drawing = true;
        body.textContent = '';
        drawing = false;

        GROUPS.forEach(([state, title]) => {
            if (state === 'idea' && !privateReady) return;
            const group = shown.filter(key => stateOf(key) === state);
            if (state === 'done') group.reverse();
            const canAdd = state === 'idea' && !query && (view === 'all' || view === 'idea');
            if (!group.length && !canAdd) return;
            const closed = collapsed.has(state);
            body.append(el('tr', { class: `group-row group-${state}` }, el('td', { colSpan: columns() },
                el('button', { type: 'button', 'data-group': state, 'aria-expanded': String(!closed) }, `${closed ? '▸' : '▾'} ${title}`),
                el('small', {}, String(group.length)))));
            if (closed) return;
            group.forEach(key => body.append(...drawRow(key, firstUpcoming)));

            const foot = (id, text) => body.append(el('tr', { class: 'foot-row' }, el('td', { colSpan: columns() }, el('button', { type: 'button', id }, text))));
            if (canAdd) foot('add-idea', '+ Add an idea');
            if (!query && (view === 'all' || view === state)) {
                if (state === 'upcoming') foot('more-future', `Show ${PAGE_DAYS} more days`);
                if (state === 'done' && pastDays < HISTORY_DAYS) foot('more-past', `Show ${PAGE_DAYS} older days`);
            }
        });
        if (!body.children.length) {
            body.append(el('tr', { class: 'foot-row' }, el('td', { colSpan: columns() },
                query ? 'Nothing matches that search.' : view === 'attention' ? 'Nothing needs your attention. Enjoy your filter coffee.' : 'Nothing here yet.')));
        }

        drawFigures(keys, firstUpcoming);
        drawViews(keys);
        $('rules-notice').hidden = privateReady && statsReady;
        $('zone-note').textContent = `Times are in your time zone${zoneAbbreviation(adminZone) ? ` (${zoneAbbreviation(adminZone)})` : ''}.`;

        body.querySelectorAll('textarea').forEach(fit);
        if (focus && $(focus.id)) {
            $(focus.id).focus({ preventScroll: true });
            $(focus.id).setSelectionRange(focus.start, focus.end);
        }
    }

    function drawFigures(keys, firstUpcoming) {
        const upcoming = keys.filter(key => stateOf(key) === 'upcoming');
        const lengths = upcoming.map(key => get(key).word).filter(Boolean).map(word => unitsOf(word).length);
        const start = DailyChallenge.liveWindow(dateOf(firstUpcoming));
        const attention = keys.filter(needsAttention).length;
        const empty = nextEmptyDay();
        const figure = (value, text) => el('div', {}, value, el('span', {}, text));
        $('tracker-figures').replaceChildren(
            figure(el('b', {}, duration(start.start - Date.now())), `until ${shortDate(dateOf(firstUpcoming))} goes live in ${start.firstZone.name} (${statusOf(firstUpcoming)[1].toLowerCase()})`),
            figure(el('b', {}, String(attention)), attention === 1 ? 'day needs attention' : 'days need attention'),
            figure(el('b', {}, shortDate(empty)), 'first empty day'),
            figure(el('div', { class: 'mix' }, ...[2, 3, 4, 5].map(length => {
                const count = lengths.filter(n => n === length).length;
                const bar = el('i', {}, String(count));
                bar.style.height = `${18 + Math.round(16 * count / Math.max(1, lengths.length / 2))}px`;
                return bar;
            })), 'coming words with 2, 3, 4, 5 letters')
        );
    }

    function drawViews(keys) {
        $('tracker-views').replaceChildren(...Object.entries(VIEWS)
            .filter(([name]) => name !== 'idea' || privateReady)
            .map(([name, [title]]) => el('button', { type: 'button', 'data-view': name, 'aria-pressed': String(view === name) },
                name === 'attention' ? `${title} (${keys.filter(needsAttention).length})` : title)));
    }

    /** Grow a cell to fit its text */
    function fit(textarea) {
        textarea.style.height = 'auto';
        if (textarea.scrollHeight) textarea.style.height = `${textarea.scrollHeight}px`;
    }

    function toast(text, isError = false) {
        $('toast').hidden = false;
        $('toast').classList.toggle('error', isError);
        $('toast-text').textContent = text;
        $('toast-undo').hidden = !history.length || pendingSaves > 0 && text === 'Saving...';
    }

    // ------------------------------------------------------------------
    // Add many words: one line per word, put into the empty days
    //   date (optional) | word | also accept | clue
    // ------------------------------------------------------------------
    let batchPlan = [];

    function batchMessage(text, isError) {
        $('batch-message').textContent = text;
        $('batch-message').className = isError ? 'error-message' : 'success-message';
    }

    function parseBatch(text) {
        return text.replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.trim())
            .filter(line => line && !line.startsWith('#'))
            .map(line => {
                const cells = line.split('|').map(cell => cell.trim());
                const pinned = /^\d{4}-\d{2}-\d{2}$/.test(cells[0]) ? cells.shift() : (cells[0] === '' ? (cells.shift(), '') : '');
                const [rawWord = '', also = '', ...clue] = cells;
                return { pinned, rawWord, also: also.split(/[,،]+/).map(w => w.trim()).filter(Boolean), hint: clue.join('|').trim() };
            });
    }

    /** Check every line and give each good word a day. Existing days are never touched. */
    async function previewBatch() {
        const rows = parseBatch($('batch-input').value);
        if (!rows.length) { batchMessage('Paste some words or choose a file first.', true); return; }
        batchMessage('Checking the schedule...', false);
        await load();

        const used = new Map();
        days.forEach((day, date) => { if (day.word) used.set(day.word, `Already used on ${shortDate(date)}`); });
        const planned = new Set();
        const free = date => !days.has(date) && !planned.has(date) && stateOf(dayKey(date)) === 'upcoming';

        rows.forEach(row => {
            row.problems = [];
            row.notes = [];
            const result = checkWord(row.rawWord);
            if (result.error) { row.problems.push(result.error); return; }
            row.word = result.word;
            row.units = result.units;
            if (used.has(row.word)) row.problems.push(used.get(row.word));
            else used.set(row.word, 'Listed twice');

            row.alsoAccept = [];
            row.also.forEach(raw => {
                const word = TeluguUtils.normalizeTeluguText(raw);
                if (word === row.word || row.alsoAccept.includes(word)) return;
                if (TeluguUtils.isTeluguWord(word) && unitsOf(word).length === row.units) row.alsoAccept.push(word);
                else row.notes.push(`${raw} left out (different length)`);
            });
            if (!row.hint) row.notes.push('No clue');
            if (row.hint.length > MAX_CLUE) row.problems.push(`Clue is over ${MAX_CLUE} characters`);
            if (clueGivesAway(row.hint, [row.word, ...row.alsoAccept])) row.problems.push('The clue contains the answer');
        });

        // Fixed dates first, then fill the gaps in order
        const good = rows.filter(row => !row.problems.length);
        good.filter(row => row.pinned).forEach(row => {
            if (free(row.pinned)) { row.dateKey = row.pinned; planned.add(row.pinned); }
            else row.notes.push(`${shortDate(row.pinned)} isn't free, moved to the next empty day`);
        });
        let date = today();
        good.filter(row => !row.dateKey).forEach(row => {
            while (!free(date)) date = DailyChallenge.nextDateKey(date);
            row.dateKey = date;
            planned.add(date);
        });

        batchMessage('', false);
        renderBatch(rows);
    }

    function renderBatch(rows) {
        const good = rows.filter(row => row.dateKey).sort((a, b) => a.dateKey < b.dateKey ? -1 : 1);
        const bad = rows.filter(row => !row.dateKey);
        const save = $('batch-save');
        batchPlan = good;
        save.hidden = !good.length;
        save.disabled = false;
        save.textContent = `Schedule ${good.length} words`;
        const box = $('batch-preview');
        box.textContent = '';
        if (!rows.length) return;

        box.append(el('p', { class: 'batch-summary' }, good.length
            ? `${good.length} words ready, ${shortDate(good[0].dateKey)} to ${shortDate(good[good.length - 1].dateKey)}.` +
              (bad.length ? ` ${bad.length} need fixing and will be skipped.` : '')
            : 'No words can be scheduled yet.'));
        [...bad, ...good].forEach(row => {
            const lines = [el('div', { class: 'br-word' }, row.word || row.rawWord || '(no word)', row.units ? el('small', {}, ` ${row.units} letters`) : '')];
            if (row.alsoAccept && row.alsoAccept.length) lines.push(el('div', { class: 'br-note' }, `Also accepts ${row.alsoAccept.join(', ')}`));
            if (row.hint) lines.push(el('div', {}, row.hint));
            row.problems.forEach(text => lines.push(el('div', { class: 'problem' }, text)));
            row.notes.forEach(text => lines.push(el('div', { class: 'br-note' }, text)));
            box.append(el('div', { class: `batch-row${row.dateKey ? '' : ' bad'}` },
                el('div', { class: 'br-date' }, row.dateKey ? shortDate(row.dateKey) : 'Skipped'), el('div', {}, ...lines)));
        });
    }

    async function saveBatch() {
        const plan = batchPlan;
        if (!plan.length) return;
        $('batch-save').disabled = true;
        batchMessage('Scheduling...', false);
        let changed = false;
        const saved = await commit(`${plan.length} words scheduled, ${shortDate(plan[0].dateKey)} to ${shortDate(plan[plan.length - 1].dateKey)}.`,
            plan.map(row => dayKey(row.dateKey)), before => {
                changed = plan.some(row => hasPuzzle(before[dayKey(row.dateKey)]) || stateOf(dayKey(row.dateKey)) !== 'upcoming');
                if (changed) throw new Error('The schedule changed since you checked.');
                return Object.fromEntries(plan.map(row => [dayKey(row.dateKey),
                    { word: row.word, hint: row.hint, alsoAccept: row.alsoAccept, note: before[dayKey(row.dateKey)].note }]));
            });
        if (saved) {
            $('batch-input').value = '';
            renderBatch([]);
            batchMessage('', false);
            toggleBatch(false);
        } else if (changed) {
            await previewBatch();
            batchMessage('The schedule changed since you checked, so the dates were worked out again. Please look them over.', true);
        } else {
            batchMessage('Nothing was scheduled. Please try again.', true);
            $('batch-save').disabled = false;
        }
        render();
    }

    function toggleBatch(open) {
        $('batch-panel').hidden = !open;
        $('batch-toggle').setAttribute('aria-expanded', String(open));
        if (open) $('batch-input').focus();
    }

    // ------------------------------------------------------------------
    // Start
    // ------------------------------------------------------------------
    function setup() {
        const rows = $('tracker-rows');
        const settle = () => setTimeout(() => { if (renderWaiting) render(); });
        document.addEventListener('pointerdown', () => { pressing = true; }, true);
        ['pointerup', 'pointercancel'].forEach(name => document.addEventListener(name, () => { pressing = false; settle(); }, true));
        rows.addEventListener('compositionstart', () => { composing = true; });
        ['compositionend', 'focusout'].forEach(name => rows.addEventListener(name, () => { composing = false; settle(); }));

        const keyAt = target => { const tr = target.closest('[data-key]'); return tr ? tr.dataset.key : ''; };

        rows.addEventListener('input', event => {
            const input = event.target;
            if (!input.dataset.field) return;
            drafts.set(input.id, input.value);
            fit(input);
        });
        rows.addEventListener('change', event => {
            const input = event.target;
            const key = keyAt(input);
            if (input.type === 'date' && input.value && input.value !== dateOf(key)) moveToDate(key, input.value);
        });
        // Leaving a cell saves it. Let focus settle on the next cell first, so the redraw can keep it there.
        rows.addEventListener('focusout', event => {
            const input = event.target;
            if (drawing || !input.dataset.field || !drafts.has(input.id)) return;
            const key = keyAt(input);
            const { value } = input;
            setTimeout(() => editCell(key, input.dataset.field, value));
        });
        rows.addEventListener('keydown', event => {
            const input = event.target;
            if (!input.dataset.field || event.isComposing) return;
            if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
            if (event.key === 'Escape') {
                const key = keyAt(input);
                const { field } = input.dataset;
                input.value = savedText(get(key), field);
                drafts.delete(cellId(key, field));
                errors.delete(cellId(key, field));
                input.blur();
                render();
            }
        });
        rows.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;
            if (button.dataset.group) {
                const { group } = button.dataset;
                if (collapsed.has(group)) collapsed.delete(group); else collapsed.add(group);
                render();
            } else if (button.dataset.action === 'pick-date') {
                const picker = button.nextElementSibling;
                try { picker.showPicker(); } catch (e) { picker.focus(); picker.click(); }
            } else if (button.dataset.action) {
                runAction(button.dataset.action, keyAt(button));
            } else if (button.id === 'add-idea') {
                const id = newId();
                ideas.set(id, blank());
                render();
                $(cellId(`idea:${id}`, 'word')).focus();
            } else if (button.id === 'more-future') {
                futureDays = Math.max(futureDays, allKeys().filter(key => stateOf(key) === 'upcoming').length) + PAGE_DAYS;
                render();
            } else if (button.id === 'more-past') {
                pastDays = Math.min(HISTORY_DAYS, pastDays + PAGE_DAYS);
                loadStats().then(render);
            }
        });

        // Drag a day (or an idea) onto a day to swap them
        const dropTarget = event => {
            const tr = event.target.closest('.word-row');
            if (!dragKey || !tr || tr.dataset.key === dragKey) return null;
            const states = [stateOf(tr.dataset.key), stateOf(dragKey)];
            return states.includes('upcoming') && states.every(s => s === 'upcoming' || s === 'idea') ? tr : null;
        };
        const clearDrop = () => rows.querySelectorAll('.drop-here').forEach(tr => tr.classList.remove('drop-here'));
        rows.addEventListener('dragstart', event => {
            if (!event.target.classList || !event.target.classList.contains('grip')) return;
            dragKey = keyAt(event.target);
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', dragKey);
            event.dataTransfer.setDragImage(event.target.closest('tr'), 10, 20);
        });
        rows.addEventListener('dragover', event => {
            clearDrop();
            const tr = dropTarget(event);
            if (tr) { event.preventDefault(); tr.classList.add('drop-here'); }
        });
        rows.addEventListener('drop', event => {
            const tr = dropTarget(event);
            if (!tr) return;
            event.preventDefault();
            const [from, to] = [dragKey, tr.dataset.key];
            dragKey = null;
            pressing = false;
            if (dateOf(to)) moveToDate(from, dateOf(to)); else moveToDate(to, dateOf(from));
        });
        rows.addEventListener('dragend', () => { dragKey = null; pressing = false; clearDrop(); settle(); });

        $('tracker-views').addEventListener('click', event => {
            const button = event.target.closest('[data-view]');
            if (button) { view = button.dataset.view; render(); }
        });
        $('tracker-search').addEventListener('input', render);
        $('tracker-retry').addEventListener('click', load);
        $('toast-undo').addEventListener('click', undo);
        $('toast-close').addEventListener('click', () => { $('toast').hidden = true; });

        $('batch-toggle').addEventListener('click', () => toggleBatch($('batch-panel').hidden));
        $('batch-file').addEventListener('change', async event => {
            const file = event.target.files[0];
            if (!file) return;
            $('batch-input').value = await file.text();
            event.target.value = '';
            previewBatch();
        });
        $('batch-check').addEventListener('click', previewBatch);
        $('batch-save').addEventListener('click', saveBatch);
        // An edited list has to be checked again before it can be scheduled
        $('batch-input').addEventListener('input', () => renderBatch([]));

        window.addEventListener('resize', () => rows.querySelectorAll('textarea').forEach(fit));
        window.addEventListener('beforeunload', event => {
            if (drafts.size || pendingSaves) event.preventDefault();
        });
        // Back on this tab after a while: another device may have changed something
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && Date.now() - loadedAt > 60000 && !drafts.size && !pendingSaves) load();
        });
    }

    /** Keep countdowns and Live / Finished right while the page is open */
    function tick() {
        if (!loadedAt || document.hidden || dragKey) return;
        const typing = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.field;
        if (!typing || statesNow() !== shownStates) render();
    }

    /** Show the tracker for a signed-in admin */
    function open(user) {
        uid = user.uid;
        if (!timer) {
            setup();
            timer = setInterval(tick, 30000);
        }
        return load();
    }

    return { open, reload: load, refresh: render, describeError };
})();

window.WordTracker = WordTracker;
