/**
 * admin.js
 * Admin panel functionality for Wordulu
 *
 * Sign-in uses Firebase Authentication (Google). Only accounts listed in the
 * Firestore "admins" collection can change words; this is enforced by the
 * Firestore security rules (firestore.rules), not just by this page.
 */

(function() {
    // DOM Elements
    const loginPanel = document.getElementById('login-panel');
    const adminContainer = document.getElementById('admin-container');
    const loginButton = document.getElementById('login-button');
    const logoutButton = document.getElementById('logout-button');
    const loginError = document.getElementById('login-error');
    const notAdminPanel = document.getElementById('not-admin-panel');

    // Keys used by the old browser-only version (migrated to Firestore once)
    const LEGACY_DAILY_WORDS_KEY = 'telugu_wordle_daily_words';
    const LEGACY_HINT_KEY = 'telugu_wordle_hint';
    const LEGACY_AUTH_KEY = 'telugu_wordle_auth';

    let currentUser = null;

    // Initialize
    function init() {
        // Old password login is gone; clear its leftover flag
        localStorage.removeItem(LEGACY_AUTH_KEY);

        loginButton.addEventListener('click', handleLogin);
        logoutButton.addEventListener('click', handleLogout);
        document.getElementById('not-admin-logout').addEventListener('click', handleLogout);
        document.getElementById('migrate-button').addEventListener('click', handleMigrateLegacy);
        document.getElementById('copy-uid-button').addEventListener('click', () => {
            navigator.clipboard.writeText(currentUser ? currentUser.uid : '');
            document.getElementById('copy-uid-button').textContent = 'Copied!';
        });

        setupTabs();
        document.getElementById('dict-add').addEventListener('click', handleAddWords);
        document.getElementById('dict-list').addEventListener('click', handleRemoveWord);

        if (!FirebaseDB.isInitialized() || !FirebaseDB.auth) {
            showLoginPanel('Firebase could not be loaded. Check your internet connection and refresh.');
            loginButton.disabled = true;
            return;
        }

        // React to sign-in / sign-out (also restores the session on reload)
        FirebaseDB.auth.onAuthStateChanged(handleAuthChange);
    }

    // ============================================================================
    // AUTHENTICATION (Firebase Auth + admins allowlist)
    // ============================================================================

    async function handleLogin() {
        loginError.textContent = '';
        try {
            const provider = new firebase.auth.GoogleAuthProvider();
            await FirebaseDB.auth.signInWithPopup(provider);
        } catch (error) {
            console.error('Sign-in failed:', error);
            if (error.code === 'auth/popup-closed-by-user') {
                loginError.textContent = 'Sign-in was cancelled.';
            } else if (location.protocol === 'file:') {
                // Google sign-in needs a real web address, not a file opened from disk
                loginError.textContent = 'Google sign-in does not work on a file opened from your computer (file://). ' +
                    'Open the page through a web server instead, e.g. run "python3 -m http.server" and visit http://localhost:8000/admin.html';
            } else if (error.code === 'auth/unauthorized-domain') {
                loginError.textContent = `This website's domain isn't allowed yet. In Firebase Console go to ` +
                    `Authentication → Settings → Authorized domains → Add domain, and add: ${location.hostname}`;
            } else {
                loginError.textContent = `Sign-in failed: ${error.message}`;
            }
        }
    }

    function handleLogout() {
        FirebaseDB.auth.signOut();
    }

    async function handleAuthChange(user) {
        currentUser = user;
        if (!user) {
            showLoginPanel();
            return;
        }

        // Is this account in the admins allowlist?
        let isAdmin = false;
        try {
            const doc = await FirebaseDB.collections.admins().doc(user.uid).get();
            isAdmin = doc.exists;
        } catch (error) {
            console.warn('Admin check failed (are the security rules published?):', error);
        }

        if (isAdmin) {
            showAdminPanel();
        } else {
            showNotAdminPanel(user);
        }
    }

    function showLoginPanel(message = '') {
        loginPanel.style.display = 'block';
        adminContainer.style.display = 'none';
        notAdminPanel.style.display = 'none';
        loginError.textContent = message;
    }

    // Signed in, but not on the allowlist: show the UID so it can be added
    function showNotAdminPanel(user) {
        loginPanel.style.display = 'none';
        adminContainer.style.display = 'none';
        notAdminPanel.style.display = 'block';
        document.getElementById('not-admin-email').textContent = user.email || user.displayName || 'this account';
        document.getElementById('not-admin-uid').textContent = user.uid;
        document.getElementById('copy-uid-button').textContent = 'Copy UID';
    }

    function showAdminPanel() {
        loginPanel.style.display = 'none';
        notAdminPanel.style.display = 'none';
        adminContainer.style.display = 'block';
        document.getElementById('signed-in-as').textContent = currentUser.email || currentUser.displayName || '';

        WordTracker.open(currentUser);
        loadPlayerStats();
        loadDictionary();
        checkLegacyData();
    }

    function showMessage(element, text, isError) {
        element.textContent = text;
        element.className = isError ? 'error-message' : 'success-message';
    }

    const { describeError } = WordTracker;

    // ------------------------------------------------------------------
    // Tabs
    // ------------------------------------------------------------------
    const TAB_KEY = 'wordulu_admin_tab';

    function setupTabs() {
        const tabs = [...document.querySelectorAll('[data-tab]')];
        const show = (name, focus) => {
            tabs.forEach(tab => {
                const on = tab.dataset.tab === name;
                tab.setAttribute('aria-selected', on ? 'true' : 'false');
                tab.tabIndex = on ? 0 : -1;
                if (on && focus) tab.focus();
                document.getElementById(`tab-${tab.dataset.tab}`).hidden = !on;
            });
            // Rows can't be measured while hidden
            if (name === 'words') WordTracker.refresh();
            try { sessionStorage.setItem(TAB_KEY, name); } catch (e) { /* private mode */ }
        };
        tabs.forEach((tab, i) => {
            tab.addEventListener('click', () => show(tab.dataset.tab));
            tab.addEventListener('keydown', event => {
                const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                if (step) show(tabs[(i + step + tabs.length) % tabs.length].dataset.tab, true);
            });
        });
        let saved = null;
        try { saved = sessionStorage.getItem(TAB_KEY); } catch (e) { /* private mode */ }
        show(tabs.some(t => t.dataset.tab === saved) ? saved : 'words');
    }

    // ------------------------------------------------------------------
    // Players: daily totals from stats/{date} (see js/analytics.js)
    // ------------------------------------------------------------------
    async function loadPlayerStats() {
        const summary = document.getElementById('player-summary');
        const table = document.getElementById('player-table');
        if (!summary || !table) return;

        // The last 14 days, newest first
        const keys = [];
        let key = DailyChallenge.getDateKey();
        for (let i = 0; i < 14; i++) { keys.push(key); key = DailyChallenge.previousDateKey(key); }

        let days;
        try {
            const docs = await Promise.all(keys.map(k => FirebaseDB.collections.stats().doc(k).get()));
            days = keys.map((k, i) => ({ date: k, ...(docs[i].exists ? docs[i].data() : {}) }));
        } catch (error) {
            summary.textContent = describeError(error);
            return;
        }

        const n = (day, field) => Number(day[field]) || 0;
        const pct = (a, b) => b ? `${Math.round(a / b * 100)}%` : '–';
        const week = days.slice(0, 7);
        const sum = field => week.reduce((total, day) => total + n(day, field), 0);

        // "Came back" rate: of yesterday's players, how many returned today
        const d1Rates = days.slice(0, 13)
            .map((day, i) => n(days[i + 1], 'visitors') ? n(day, 'returnD1') / n(days[i + 1], 'visitors') : null)
            .filter(rate => rate !== null);
        const d1 = d1Rates.length ? `${Math.round(d1Rates.reduce((a, b) => a + b, 0) / d1Rates.length * 100)}%` : '–';

        const boxes = [
            [n(days[0], 'visitors'), 'players today'],
            [Math.round(sum('visitors') / 7), 'a day, last 7 days'],
            [d1, 'came back next day'],
            [pct(sum('shared'), sum('played')), 'of players shared'],
            [sum('coffee'), 'coffee taps, 7 days']
        ];
        summary.innerHTML = '';
        boxes.forEach(([value, label]) => {
            const box = document.createElement('div');
            box.className = 'ps-box';
            const b = document.createElement('b');
            b.textContent = value;
            const span = document.createElement('span');
            span.textContent = label;
            box.append(b, span);
            summary.appendChild(box);
        });

        const max = Math.max(1, ...days.map(day => n(day, 'visitors')));
        const head = ['Date', 'Players', 'New', 'Came back', 'Played', 'Won', 'Shared', '📱 / అ / A'];
        table.innerHTML = '';
        const headRow = table.insertRow();
        head.forEach(label => {
            const th = document.createElement('th');
            th.textContent = label;
            headRow.appendChild(th);
        });
        days.forEach(day => {
            const row = table.insertRow();
            const [y, m, d] = day.date.split('-').map(Number);
            row.insertCell().textContent = new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
            const players = row.insertCell();
            const bar = document.createElement('span');
            bar.className = 'bar';
            bar.style.width = `${Math.round(n(day, 'visitors') / max * 60)}px`;
            players.append(bar, String(n(day, 'visitors')));
            row.insertCell().textContent = n(day, 'newVisitors');
            row.insertCell().textContent = n(day, 'returnD1');
            row.insertCell().textContent = n(day, 'played');
            row.insertCell().textContent = n(day, 'won');
            row.insertCell().textContent = n(day, 'shared');
            row.insertCell().textContent = `${n(day, 'level_phone')} / ${n(day, 'level_native')} / ${n(day, 'level_learner')}`;
        });
    }

    // ============================================================================
    // ONE-TIME MIGRATION of words/hints saved by the old browser-only admin page
    // ============================================================================

    function readLegacyEntries() {
        const entries = {};
        try {
            const words = JSON.parse(localStorage.getItem(LEGACY_DAILY_WORDS_KEY) || '{}');
            Object.keys(words).forEach(date => { entries[date] = { word: words[date] }; });

            const hint = JSON.parse(localStorage.getItem(LEGACY_HINT_KEY) || 'null');
            if (hint && hint.date && hint.text) {
                entries[hint.date] = Object.assign(entries[hint.date] || {}, { hint: hint.text });
            }
        } catch (e) {
            console.warn('Could not read old browser-saved words:', e);
        }
        return entries;
    }

    function checkLegacyData() {
        const count = Object.keys(readLegacyEntries()).length;
        const panel = document.getElementById('migrate-panel');
        panel.style.display = count ? 'block' : 'none';
        document.getElementById('migrate-count').textContent = count;
    }

    async function handleMigrateLegacy() {
        const entries = readLegacyEntries();
        const message = document.getElementById('migrate-message');
        const batch = FirebaseDB.db.batch();

        Object.keys(entries).forEach(dateKey => {
            const entry = {
                revealAt: firebase.firestore.Timestamp.fromDate(DailyChallenge.revealAtFor(dateKey)),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedBy: currentUser.uid
            };
            if (entries[dateKey].word) entry.word = TeluguUtils.normalizeTeluguText(entries[dateKey].word);
            if (entries[dateKey].hint) entry.hint = entries[dateKey].hint;
            // merge: don't wipe anything already scheduled in Firestore
            batch.set(FirebaseDB.collections.dailyWords().doc(dateKey), entry, { merge: true });
        });

        try {
            await batch.commit();
            localStorage.removeItem(LEGACY_DAILY_WORDS_KEY);
            localStorage.removeItem(LEGACY_HINT_KEY);
            showMessage(message, `Uploaded ${Object.keys(entries).length} entries to Firestore.`, false);
            checkLegacyData();
            WordTracker.reload();
        } catch (error) {
            showMessage(message, describeError(error), true);
        }
    }

    // ============================================================================
    // DICTIONARY: extra words players may guess (Firestore "words", public)
    // ============================================================================
    let extraWords = [];

    async function loadDictionary() {
        extraWords = await FirestoreWords.fetchAllWords();
        extraWords.sort((a, b) => a.word.localeCompare(b.word));
        const base = TeluguWordList.mainWordList.length;
        document.getElementById('dict-count').textContent = `${base} built-in words + ${extraWords.length} you added`;

        const list = document.getElementById('dict-list');
        list.textContent = extraWords.length ? '' : 'Nothing added yet.';
        extraWords.forEach(item => {
            const chip = document.createElement('span');
            chip.className = 'dict-word';
            chip.textContent = item.word;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.dataset.id = item.id;
            remove.textContent = '×';
            remove.setAttribute('aria-label', `Remove ${item.word}`);
            chip.appendChild(remove);
            list.appendChild(chip);
        });
    }

    async function handleAddWords() {
        const input = document.getElementById('dict-input');
        const message = document.getElementById('dict-message');
        const typed = input.value.split(/[\n,،]+/).map(w => TeluguUtils.normalizeTeluguText(w.trim())).filter(Boolean);
        if (!typed.length) { showMessage(message, 'Type at least one word.', true); return; }

        const known = new Set([...TeluguWordList.mainWordList, ...extraWords.map(item => item.word)].map(w => TeluguUtils.normalizeTeluguText(w)));
        const words = [];
        const problems = [];
        typed.forEach(word => {
            const units = TeluguUtils.splitTeluguWord(word).length;
            if (!TeluguUtils.isTeluguWord(word)) problems.push(`${word}: not a Telugu word`);
            else if (units < 2 || units > 5) problems.push(`${word}: ${units} letters, needs 2 to 5`);
            else if (known.has(word)) problems.push(`${word}: already there`);
            else { known.add(word); words.push({ word, category: 'Custom', units, isTarget: false }); }
        });

        if (words.length) {
            showMessage(message, 'Adding...', false);
            const result = await FirestoreWords.addWordsBatch(words);
            if (!result.success) { showMessage(message, `Nothing was added. ${result.error}`, true); return; }
            input.value = '';
            await loadDictionary();
        }
        showMessage(message, [words.length ? `Added ${words.length}.` : 'Nothing new to add.',
            problems.length ? `Skipped ${problems.join('; ')}.` : ''].join(' ').trim(), !words.length);
    }

    async function handleRemoveWord(event) {
        const button = event.target.closest('[data-id]');
        if (!button) return;
        const item = extraWords.find(w => w.id === button.dataset.id);
        if (!item || !confirm(`Remove ${item.word} from the dictionary?`)) return;
        const result = await FirestoreWords.deleteWord(item.id);
        showMessage(document.getElementById('dict-message'),
            result.success ? `Removed ${item.word}.` : `Not removed. ${result.error}`, !result.success);
        if (result.success) loadDictionary();
    }

    // Initialize when DOM is ready
    document.addEventListener('DOMContentLoaded', init);
})();
