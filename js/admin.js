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
    const currentWordDisplay = document.getElementById('current-word');
    const currentWordMeta = document.getElementById('current-word-meta');
    const newWordInput = document.getElementById('new-word');
    const wordDateInput = document.getElementById('word-date');
    const hintInput = document.getElementById('hint-input');
    const alsoAcceptInput = document.getElementById('also-accept-input');
    const setWordButton = document.getElementById('set-word-button');
    const deleteEntryButton = document.getElementById('delete-entry-button');
    const wordMessage = document.getElementById('word-message');
    const entryStatus = document.getElementById('entry-status');
    const wordHistory = document.getElementById('word-history');

    // Keys used by the old browser-only version (migrated to Firestore once)
    const LEGACY_DAILY_WORDS_KEY = 'telugu_wordle_daily_words';
    const LEGACY_HINT_KEY = 'telugu_wordle_hint';
    const LEGACY_AUTH_KEY = 'telugu_wordle_auth';
    const CUSTOM_WORDS_KEY = 'telugu_wordle_custom_words';

    let currentUser = null;

    // Initialize
    function init() {
        // Old password login is gone; clear its leftover flag
        localStorage.removeItem(LEGACY_AUTH_KEY);

        loginButton.addEventListener('click', handleLogin);
        logoutButton.addEventListener('click', handleLogout);
        document.getElementById('not-admin-logout').addEventListener('click', handleLogout);
        setWordButton.addEventListener('click', handleSaveEntry);
        deleteEntryButton.addEventListener('click', handleDeleteEntry);
        wordDateInput.addEventListener('change', () => selectDate(wordDateInput.value));
        document.getElementById('migrate-button').addEventListener('click', handleMigrateLegacy);
        document.getElementById('copy-uid-button').addEventListener('click', () => {
            navigator.clipboard.writeText(currentUser ? currentUser.uid : '');
            document.getElementById('copy-uid-button').textContent = 'Copied!';
        });

        setupTabs();
        setupEditor();
        setupBatch();

        // Word management listeners
        const addManualWordButton = document.getElementById('add-manual-word-button');
        const addBulkWordsButton = document.getElementById('add-bulk-words-button');
        const clearCustomWordsButton = document.getElementById('clear-custom-words-button');

        if (addManualWordButton) addManualWordButton.addEventListener('click', handleAddManualWord);
        if (addBulkWordsButton) addBulkWordsButton.addEventListener('click', handleAddBulkWords);
        if (clearCustomWordsButton) clearCustomWordsButton.addEventListener('click', handleClearCustomWords);

        // Default the date picker to TODAY (local date). Defaulting to
        // tomorrow made it easy to save today's hint for the wrong day.
        wordDateInput.value = DailyChallenge.getDateKey();
        document.getElementById('date-today-button').addEventListener('click', () => setDateOffset(0));
        document.getElementById('date-tomorrow-button').addEventListener('click', () => setDateOffset(1));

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

        loadCurrentWord();
        loadSelectedEntry();
        loadWordHistory();
        loadPlanner();
        loadPlayerStats();
        checkLegacyData();

        // Keep the live/finished badges and countdowns current
        if (!timingTimer) {
            timingTimer = setInterval(() => {
                renderDateLabel();
                renderDeadline();
                renderPlanner();
            }, 30000);
        }

        // Load word management data
        updateWordCounts();
        displayCustomWords();
    }

    // ============================================================================
    // DAILY WORD + HINT (stored in Firestore: dailyWords/{YYYY-MM-DD})
    // ============================================================================

    function dailyDoc(dateKey) {
        return FirebaseDB.collections.dailyWords().doc(dateKey);
    }

    /**
     * Everything scheduled from a year ago onwards, oldest first.
     * Ask Firestore for ascending dates only: newest-first by document ID
     * fails unless a special index is created by hand.
     */
    async function fetchSchedule() {
        const snapshot = await FirebaseDB.collections.dailyWords()
            .orderBy(firebase.firestore.FieldPath.documentId())
            .startAt(addDays(DailyChallenge.getDateKey(), -365))
            .get();
        const entries = [];
        snapshot.forEach(doc => entries.push({ id: doc.id, data: doc.data() }));
        return entries;
    }

    function showMessage(element, text, isError) {
        element.textContent = text;
        element.className = isError ? 'error-message' : 'success-message';
    }

    function describeError(error) {
        if (error && error.code === 'permission-denied') {
            return 'Permission denied. Make sure the security rules from firestore.rules are published and your account is in the "admins" collection.';
        }
        return (error && error.message) || String(error);
    }

    // Today's puzzle, exactly as players will get it
    async function loadCurrentWord() {
        currentWordDisplay.textContent = 'Loading...';
        const puzzle = await DailyChallenge.load();
        const units = TeluguUtils.splitTeluguWord(puzzle.word).length;
        currentWordDisplay.textContent = `${puzzle.word} (${units} units)`;
        currentWordMeta.textContent =
            (puzzle.source === 'firestore' ? 'Scheduled by admin' : 'Picked automatically (nothing scheduled)') +
            ` · ${puzzle.date}` +
            (puzzle.hint ? ` · Hint: ${puzzle.hint}` : ' · No hint') +
            (puzzle.alsoAccept.length ? ` · Also accepted: ${puzzle.alsoAccept.join(', ')}` : '');
    }

    function setDateOffset(days) {
        selectDate(addDays(DailyChallenge.getDateKey(), days));
    }

    function addDays(dateKey, days) {
        const [y, m, d] = dateKey.split('-').map(Number);
        return DailyChallenge.getDateKey(new Date(y, m - 1, d + days));
    }

    /** "Thu 24 Dec" */
    function shortDate(dateKey) {
        const [y, m, d] = dateKey.split('-').map(Number);
        return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    }

    // ------------------------------------------------------------------
    // Tabs, and the "you are editing this day" editor
    // ------------------------------------------------------------------
    const TAB_KEY = 'wordulu_admin_tab';
    const PLANNER_DAYS = 14;
    let plannerPage = 0;       // 0 = the two weeks from yesterday, 1 = the next two...
    let deadlineDays = [];     // the first page, which the deadline banner needs
    let editorDate = '';       // the day the form fields belong to
    let editorSaved = '';      // the form as last loaded or saved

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
        show(tabs.some(t => t.dataset.tab === saved) ? saved : 'schedule');
    }

    function formSnapshot() {
        return JSON.stringify([newWordInput.value.trim(), hintInput.value.trim(), alsoAcceptInput.value.trim()]);
    }

    function hasUnsavedChanges() {
        return !!editorDate && formSnapshot() !== editorSaved;
    }

    /** Switch the editor to another day, without silently losing typed changes. */
    function selectDate(dateKey, { scroll = false } = {}) {
        if (!dateKey) { wordDateInput.value = editorDate; return; }
        if (dateKey !== editorDate && hasUnsavedChanges() &&
            !confirm(`You have unsaved changes for ${shortDate(editorDate)}.\n\nLeave them and open ${shortDate(dateKey)}?`)) {
            wordDateInput.value = editorDate;
            return;
        }
        wordDateInput.value = dateKey;
        loadSelectedEntry();
        if (scroll) document.getElementById('day-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function setupEditor() {
        document.getElementById('day-prev').addEventListener('click', () => selectDate(addDays(wordDateInput.value, -1)));
        document.getElementById('day-next').addEventListener('click', () => selectDate(addDays(wordDateInput.value, 1)));
        document.getElementById('planner-prev').addEventListener('click', () => { plannerPage--; loadPlanner(); });
        document.getElementById('planner-next').addEventListener('click', () => { plannerPage++; loadPlanner(); });
        [newWordInput, hintInput, alsoAcceptInput].forEach(input => input.addEventListener('input', renderUnsaved));
        window.addEventListener('beforeunload', event => {
            if (hasUnsavedChanges()) event.preventDefault();
        });
    }

    function renderUnsaved() {
        document.getElementById('unsaved-note').hidden = !hasUnsavedChanges();
        const units = TeluguUtils.splitTeluguWord(TeluguUtils.normalizeTeluguText(newWordInput.value.trim()));
        document.getElementById('word-units').textContent = newWordInput.value.trim()
            ? `${units.join(' · ')}  =  ${units.length} letters` : '';
    }

    /**
     * Describe a date key relative to the admin's today, e.g.
     * "Today, Fri 18 Dec" / "Tomorrow, Sat 19 Dec" / "In 3 days, ...".
     */
    function describeDate(dateKey) {
        const [y, m, d] = dateKey.split('-').map(Number);
        const date = new Date(y, m - 1, d);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const days = Math.round((date - today) / 86400000);
        const pretty = date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
        const relative = days === 0 ? 'Today'
            : days === 1 ? 'Tomorrow'
            : days === -1 ? 'Yesterday'
            : days > 1 ? `In ${days} days` : `${-days} days ago`;
        return { days, text: `${relative}, ${pretty}` };
    }

    // ------------------------------------------------------------------
    // Timing: when does each date go live, and how long is left to edit it?
    // ------------------------------------------------------------------
    const adminZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const adminIsInIndia = adminZone === 'Asia/Kolkata' || adminZone === 'Asia/Calcutta';
    let timingTimer = null;
    let plannerDays = [];          // [{dateKey, data}] for the 7-day strip
    let selectedEntryData = null;  // what's saved for the date in the form

    function formatAt(date, timeZone) {
        return date.toLocaleString(undefined, {
            timeZone, weekday: 'short', day: 'numeric', month: 'short',
            hour: 'numeric', minute: '2-digit'
        });
    }

    /** "Fri 18 Dec, 1:30 PM (India: Sat 19 Dec, 12:00 AM)" */
    function formatBoth(date) {
        const mine = formatAt(date, adminZone);
        return adminIsInIndia ? mine : `${mine} (India: ${formatAt(date, 'Asia/Kolkata')})`;
    }

    /** "2 days 3 hrs" / "5 hrs 12 min" / "8 min" */
    function formatDuration(ms) {
        const minutes = Math.max(0, Math.round(ms / 60000));
        const days = Math.floor(minutes / 1440);
        const hours = Math.floor((minutes % 1440) / 60);
        const mins = minutes % 60;
        if (days) return `${days} day${days > 1 ? 's' : ''}${hours ? ` ${hours} hr${hours > 1 ? 's' : ''}` : ''}`;
        if (hours) return `${hours} hr${hours > 1 ? 's' : ''}${mins ? ` ${mins} min` : ''}`;
        return `${mins} min`;
    }

    /** 'upcoming' (safe to edit), 'live' (someone is playing it) or 'done'. */
    function dateState(dateKey, now = Date.now()) {
        const win = DailyChallenge.liveWindow(dateKey);
        if (now < win.start.getTime()) return { state: 'upcoming', win };
        if (now < win.end.getTime()) return { state: 'live', win };
        return { state: 'done', win };
    }

    // The coloured line under the date: is it safe to edit, and until when?
    function renderDateTiming() {
        const box = document.getElementById('date-timing');
        if (!box) return;
        const dateKey = wordDateInput.value;
        if (!dateKey) { box.style.display = 'none'; return; }

        const now = Date.now();
        const { state, win } = dateState(dateKey, now);
        box.style.display = 'block';
        box.className = `date-timing ${state}`;
        if (state === 'upcoming') {
            box.innerHTML = '';
            const strong = document.createElement('strong');
            strong.textContent = `✏️ Safe to edit for ${formatDuration(win.start - now)}.`;
            box.appendChild(strong);
            box.appendChild(document.createTextNode(
                ` Goes live in ${win.firstZone.name} at ${formatBoth(win.start)}.`));
        } else if (state === 'live') {
            const playing = win.starts.filter(s => s.start.getTime() <= now).map(s => s.zone.name);
            box.innerHTML = '';
            const strong = document.createElement('strong');
            strong.textContent = '🔴 Live now.';
            box.appendChild(strong);
            box.appendChild(document.createTextNode(
                ` Being played in ${playing.join(', ')}. Hint changes show up right away; ` +
                `players who already started keep the word they had. Finishes ${formatBoth(win.end)}.`));
        } else {
            box.textContent = `🔒 Finished everywhere on ${formatBoth(win.end)}. Changes won't reach anyone.`;
        }
    }

    // The banner at the top: the next date that hasn't started anywhere yet
    function renderDeadline() {
        const box = document.getElementById('next-deadline');
        if (!box) return;
        const now = Date.now();
        let dateKey = DailyChallenge.getDateKey();
        // Walk forward to the first date still upcoming everywhere
        for (let i = 0; i < 4 && dateState(dateKey, now).state !== 'upcoming'; i++) {
            dateKey = DailyChallenge.nextDateKey(dateKey);
        }
        const { win } = dateState(dateKey, now);
        const firstZone = document.getElementById('first-zone-name');
        if (firstZone) firstZone.textContent = win.firstZone.name;

        const known = deadlineDays.find(d => d.dateKey === dateKey);
        const data = known ? known.data : undefined;
        const word = data && data.word;
        const hint = data && data.hint;
        const when = describeDate(dateKey).text;

        box.innerHTML = '';
        const title = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = `⏰ Next up: ${when}`;
        title.appendChild(strong);
        title.appendChild(document.createTextNode(` · ${formatDuration(win.start - now)} left`));
        box.appendChild(title);

        const status = document.createElement('div');
        if (data === undefined) {
            status.textContent = 'Checking what is scheduled...';
            box.className = 'deadline-box';
        } else if (word && hint) {
            status.textContent = `✅ Ready: ${word} with a hint.`;
            box.className = 'deadline-box ok';
        } else if (word) {
            status.textContent = `⚠️ ${word} is set, but there's no hint yet.`;
            box.className = 'deadline-box todo';
        } else {
            status.textContent = `⚠️ Nothing scheduled: players get the automatic word ${TeluguWordList.getWordOfDay(dateKey)}${hint ? ' (with your hint)' : ' with no hint'}.`;
            box.className = 'deadline-box todo';
        }
        box.appendChild(status);

        // One tap to the day that needs attention
        if (dateKey !== wordDateInput.value) {
            const open = document.createElement('button');
            open.type = 'button';
            open.className = 'link-button';
            open.textContent = `Open ${shortDate(dateKey)} →`;
            open.addEventListener('click', () => selectDate(dateKey));
            box.appendChild(open);
        }

        const small = document.createElement('small');
        small.textContent = `Set it before ${formatBoth(win.start)}, when it starts in ${win.firstZone.name}.`;
        box.appendChild(small);
    }

    // Two-week calendar: starts yesterday, so the live days are visible
    async function loadPlanner() {
        const keys = [];
        let key = addDays(DailyChallenge.getDateKey(), -1 + plannerPage * PLANNER_DAYS);
        for (let i = 0; i < PLANNER_DAYS; i++) { keys.push(key); key = DailyChallenge.nextDateKey(key); }
        try {
            const docs = await Promise.all(keys.map(k => dailyDoc(k).get()));
            plannerDays = keys.map((k, i) => ({ dateKey: k, data: docs[i].exists ? docs[i].data() : null }));
        } catch (error) {
            plannerDays = [];
            const planner = document.getElementById('week-planner');
            if (planner) planner.textContent = describeError(error);
        }
        const range = document.getElementById('planner-range');
        if (range) range.textContent = `${shortDate(keys[0])} – ${shortDate(keys[keys.length - 1])}`;
        renderPlanner();
        if (plannerPage === 0) deadlineDays = plannerDays;
        renderDeadline();
    }

    function renderPlanner() {
        const planner = document.getElementById('week-planner');
        if (!planner || !plannerDays.length) return;
        planner.innerHTML = '';
        const now = Date.now();
        plannerDays.forEach(({ dateKey, data }) => {
            const { state } = dateState(dateKey, now);
            const [y, m, d] = dateKey.split('-').map(Number);
            const date = new Date(y, m - 1, d);

            const cell = document.createElement('button');
            cell.type = 'button';
            cell.className = `plan-day ${state}` + (dateKey === wordDateInput.value ? ' selected' : '');
            cell.dataset.date = dateKey;

            const top = document.createElement('div');
            top.className = 'pd-date';
            top.textContent = date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
            const word = document.createElement('div');
            word.className = 'pd-word' + (data && data.word ? '' : ' auto');
            word.textContent = (data && data.word) || TeluguWordList.getWordOfDay(dateKey);
            word.title = data && data.word ? 'Scheduled' : 'Automatic word';
            const info = document.createElement('div');
            info.className = 'pd-state';
            const icon = state === 'upcoming' ? '' : state === 'live' ? '🔴 live' : '🔒';
            const extras = data && Array.isArray(data.alsoAccept) ? data.alsoAccept.length : 0;
            info.textContent = `${icon} ${data && data.hint ? '💡' : 'no clue'}${extras ? ` +${extras}` : ''}`;

            cell.append(top, word, info);
            cell.addEventListener('click', () => selectDate(dateKey, { scroll: true }));
            planner.appendChild(cell);
        });
    }

    function renderDateLabel() {
        const label = document.getElementById('date-relative');
        if (!wordDateInput.value) { label.textContent = ''; return; }
        const { days, text } = describeDate(wordDateInput.value);
        label.textContent = shortDate(wordDateInput.value);
        document.getElementById('date-when').textContent = text.split(',')[0];
        setWordButton.textContent = `Save for ${shortDate(wordDateInput.value)}`;
        document.getElementById('day-editor').dataset.state = dateState(wordDateInput.value).state;
        document.getElementById('date-today-button').classList.toggle('active', days === 0);
        document.getElementById('date-tomorrow-button').classList.toggle('active', days === 1);
        renderDateTiming();
        renderPlanner();
    }

    // Prefill the form with whatever is already saved for the chosen date
    // keepMessage: true after a save/remove, so its confirmation stays visible
    async function loadSelectedEntry({ keepMessage = false } = {}) {
        const dateKey = wordDateInput.value;
        if (!keepMessage) wordMessage.textContent = '';
        editorDate = '';
        renderDateLabel();
        if (!dateKey) return;

        entryStatus.textContent = 'Checking this date...';
        selectedEntryData = undefined;
        try {
            const doc = await dailyDoc(dateKey).get();
            if (wordDateInput.value !== dateKey) return; // moved on to another day meanwhile
            const data = doc.exists ? doc.data() : null;
            selectedEntryData = data;
            newWordInput.value = (data && data.word) || '';
            hintInput.value = (data && data.hint) || '';
            alsoAcceptInput.value = (data && Array.isArray(data.alsoAccept)) ? data.alsoAccept.join(', ') : '';
            deleteEntryButton.style.display = data ? 'inline-block' : 'none';
            editorDate = dateKey;
            editorSaved = formSnapshot();
            renderUnsaved();
            renderDeadline();
            entryStatus.textContent = data
                ? (data.word ? 'Saved for this day. Saving again replaces it.' : `Automatic word ${TeluguWordList.getWordOfDay(dateKey)}, with your clue.`)
                : `Nothing saved yet. Players get the automatic word: ${TeluguWordList.getWordOfDay(dateKey)}`;
        } catch (error) {
            entryStatus.textContent = describeError(error);
        }
    }

    /**
     * Validate a word for use as a daily answer.
     * @returns {{ok: boolean, word?: string, units?: number, error?: string}}
     */
    function validateDailyWord(rawWord) {
        const word = TeluguUtils.normalizeTeluguText(rawWord);

        // It doesn't have to be in the dictionary: the game accepts each day's
        // answer on its day, and adding it early would give it away
        if (!TeluguUtils.isTeluguWord(word)) {
            return { ok: false, error: `"${rawWord}" isn't Telugu text. Type the word in Telugu.` };
        }

        const units = TeluguUtils.splitTeluguWord(word).length;
        if (units < 2 || units > 5) {
            return { ok: false, error: `Word must be 2-5 Telugu units in length (found ${units} units)` };
        }

        return { ok: true, word, units };
    }

    async function handleSaveEntry() {
        const dateKey = wordDateInput.value;
        const rawWord = newWordInput.value.trim();
        const hint = hintInput.value.trim();
        const alsoAcceptRaw = alsoAcceptInput.value.split(/[,،\n]+/).map(w => w.trim()).filter(Boolean);

        if (!dateKey) {
            showMessage(wordMessage, 'Please choose a date', true);
            return;
        }
        if (!rawWord && !hint && !alsoAcceptRaw.length) {
            showMessage(wordMessage, 'Enter a word, a hint, or extra answers', true);
            return;
        }

        const entry = {
            revealAt: firebase.firestore.Timestamp.fromDate(DailyChallenge.revealAtFor(dateKey)),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedBy: currentUser.uid
        };

        let summary;
        if (rawWord) {
            const result = validateDailyWord(rawWord);
            if (!result.ok) {
                showMessage(wordMessage, result.error, true);
                return;
            }
            entry.word = result.word;
            summary = `Word "${result.word}" (${result.units} units)`;
        } else {
            summary = `Hint for the automatic word "${TeluguWordList.getWordOfDay(dateKey)}"`;
        }
        if (hint) entry.hint = hint;

        const answer = entry.word || TeluguWordList.getWordOfDay(dateKey);

        // Extra correct answers (e.g. synonyms) must fit the same grid
        if (alsoAcceptRaw.length) {
            const answerUnits = TeluguUtils.splitTeluguWord(answer).length;
            const extras = [];
            for (const raw of alsoAcceptRaw) {
                const w = TeluguUtils.normalizeTeluguText(raw);
                const units = TeluguUtils.splitTeluguWord(w).length;
                if (!TeluguUtils.isTeluguWord(w)) {
                    showMessage(wordMessage, `"${raw}" isn't Telugu text. Type extra answers in Telugu.`, true);
                    return;
                }
                if (units !== answerUnits) {
                    showMessage(wordMessage, `"${raw}" has ${units} units but the answer "${answer}" has ${answerUnits}. Extra answers must be the same length.`, true);
                    return;
                }
                if (w !== answer && !extras.includes(w)) extras.push(w);
            }
            if (extras.length) {
                entry.alsoAccept = extras;
                summary += ` (also accepting ${extras.join(', ')})`;
            }
        }

        // Guard against a hint that gives the answer away
        if (hint && TeluguUtils.normalizeTeluguText(hint).includes(TeluguUtils.normalizeTeluguText(answer))) {
            const proceed = confirm(`Heads up: this hint contains the answer for ${describeDate(dateKey).text} ("${answer}"). Players who tap 💡 will see the answer.\n\nSave it anyway?`);
            if (!proceed) {
                showMessage(wordMessage, 'Not saved. Try a hint that doesn\'t include the answer.', true);
                return;
            }
        }

        // Changing the answer while people are playing it
        if (dateState(dateKey).state === 'live') {
            const before = (selectedEntryData && selectedEntryData.word) || TeluguWordList.getWordOfDay(dateKey);
            if (answer !== before) {
                const proceed = confirm(`${describeDate(dateKey).text} is live right now with the answer "${before}".\n\n` +
                    `Players who already started keep "${before}". Only people who haven't played yet get "${answer}", ` +
                    `so friends may end up with different words today.\n\nChange it anyway?`);
                if (!proceed) {
                    showMessage(wordMessage, 'Not saved. The live word stays as it was.', true);
                    return;
                }
            }
        }

        showMessage(wordMessage, 'Saving...', false);
        try {
            await dailyDoc(dateKey).set(entry);
            const when = describeDate(dateKey);
            const { state, win } = dateState(dateKey);
            const timing = state === 'live' ? 'It is live now: players see it when they open or refresh the game.'
                : state === 'upcoming' ? `Players get it from ${formatBoth(win.start)}, not before.`
                : `That date has finished everywhere, so players won't see it.`;
            showMessage(wordMessage, `✅ ${summary}${hint ? ' with hint' : ''} saved for ${when.text}. ${timing}`, state === 'done');
            loadCurrentWord();
            loadSelectedEntry({ keepMessage: true });
            loadWordHistory();
            loadPlanner();
        } catch (error) {
            console.error('Error saving daily word:', error);
            showMessage(wordMessage, describeError(error), true);
        }
    }

    async function handleDeleteEntry() {
        const dateKey = wordDateInput.value;
        if (!dateKey || !confirm(`Remove the scheduled word/hint for ${dateKey}? Players will get the automatic word instead.`)) {
            return;
        }
        try {
            await dailyDoc(dateKey).delete();
            showMessage(wordMessage, `Removed the entry for ${describeDate(dateKey).text}.`, false);
            loadCurrentWord();
            loadSelectedEntry({ keepMessage: true });
            loadWordHistory();
            loadPlanner();
        } catch (error) {
            showMessage(wordMessage, describeError(error), true);
        }
    }

    // ------------------------------------------------------------------
    // Add a batch: one line per word, scheduled into the empty days
    //   date (optional) | word | also accept | clue
    // ------------------------------------------------------------------
    let batchPlan = [];

    function setupBatch() {
        const input = document.getElementById('batch-input');
        document.getElementById('batch-file').addEventListener('change', async event => {
            const file = event.target.files[0];
            if (!file) return;
            input.value = await file.text();
            event.target.value = '';
            previewBatch();
        });
        document.getElementById('batch-check').addEventListener('click', previewBatch);
        document.getElementById('batch-save').addEventListener('click', saveBatch);
        // An edited list has to be checked again before it can be scheduled
        input.addEventListener('input', () => renderBatch([]));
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
        const message = document.getElementById('batch-message');
        const rows = parseBatch(document.getElementById('batch-input').value);
        if (!rows.length) { showMessage(message, 'Paste some words or choose a file first.', true); return; }
        showMessage(message, 'Checking the schedule...', false);

        let taken;
        try {
            const entries = await fetchSchedule();
            taken = new Map(entries.map(entry => [entry.id, entry.data]));
        } catch (error) {
            showMessage(message, describeError(error), true);
            return;
        }

        const used = new Map();
        taken.forEach((data, key) => { if (data.word) used.set(data.word, `Already used on ${shortDate(key)}`); });
        const free = key => !taken.has(key) && dateState(key).state === 'upcoming';
        const planned = new Set();

        rows.forEach(row => {
            row.problems = [];
            row.notes = [];
            const result = validateDailyWord(row.rawWord);
            if (!result.ok) { row.problems.push(result.error); return; }
            row.word = result.word;
            row.units = result.units;
            if (used.has(row.word)) row.problems.push(used.get(row.word));
            else used.set(row.word, 'Listed twice');

            row.alsoAccept = [];
            row.also.forEach(raw => {
                const w = TeluguUtils.normalizeTeluguText(raw);
                if (w === row.word || row.alsoAccept.includes(w)) return;
                if (TeluguUtils.isTeluguWord(w) && TeluguUtils.splitTeluguWord(w).length === row.units) row.alsoAccept.push(w);
                else row.notes.push(`${raw} left out (different length)`);
            });
            if (!row.hint) row.notes.push('No clue');
            if (row.hint.length > 300) row.problems.push('Clue is over 300 characters');
            const clue = TeluguUtils.normalizeTeluguText(row.hint);
            if ([row.word, ...row.alsoAccept].some(w => clue.includes(w))) row.problems.push('The clue contains the answer');
        });

        // Fixed dates first, then fill the gaps in order
        rows.filter(r => !r.problems.length && r.pinned).forEach(row => {
            if (free(row.pinned) && !planned.has(row.pinned)) { row.dateKey = row.pinned; planned.add(row.pinned); }
            else row.notes.push(`${shortDate(row.pinned)} isn't free, moved to the next empty day`);
        });
        let key = DailyChallenge.getDateKey();
        rows.filter(r => !r.problems.length && !r.dateKey).forEach(row => {
            while (!free(key) || planned.has(key)) key = DailyChallenge.nextDateKey(key);
            row.dateKey = key;
            planned.add(key);
        });

        message.textContent = '';
        renderBatch(rows);
    }

    function renderBatch(rows) {
        const good = rows.filter(r => r.dateKey).sort((a, b) => a.dateKey < b.dateKey ? -1 : 1);
        const bad = rows.filter(r => !r.dateKey);
        batchPlan = good;
        const box = document.getElementById('batch-preview');
        const save = document.getElementById('batch-save');
        box.innerHTML = '';
        save.hidden = !good.length;
        save.disabled = false;
        if (!rows.length) return;

        const summary = document.createElement('p');
        summary.className = 'batch-summary';
        summary.textContent = good.length
            ? `${good.length} words ready, ${shortDate(good[0].dateKey)} to ${shortDate(good[good.length - 1].dateKey)}.` +
              (bad.length ? ` ${bad.length} need fixing and will be skipped.` : '')
            : 'No words can be scheduled yet.';
        box.appendChild(summary);
        save.textContent = `Schedule ${good.length} words`;

        const line = (className, text) => {
            const el = document.createElement('div');
            el.className = className;
            el.textContent = text;
            return el;
        };
        [...bad, ...good].forEach(row => {
            const item = document.createElement('div');
            item.className = 'batch-row' + (row.dateKey ? '' : ' bad');
            item.appendChild(line('br-date', row.dateKey ? shortDate(row.dateKey) : 'Skipped'));
            const body = document.createElement('div');
            const word = line('br-word', row.word || row.rawWord || '(no word)');
            if (row.units) word.appendChild(Object.assign(document.createElement('small'), { textContent: ` ${row.units} letters` }));
            body.appendChild(word);
            if (row.alsoAccept && row.alsoAccept.length) body.appendChild(line('br-also', `Also accepts ${row.alsoAccept.join(', ')}`));
            if (row.hint) body.appendChild(line('br-clue', `💡 ${row.hint}`));
            row.problems.forEach(text => body.appendChild(line('br-problem', text)));
            row.notes.forEach(text => body.appendChild(line('br-note', text)));
            item.appendChild(body);
            box.appendChild(item);
        });
    }

    async function saveBatch() {
        const message = document.getElementById('batch-message');
        const save = document.getElementById('batch-save');
        const plan = batchPlan;
        if (!plan.length) return;
        save.disabled = true;
        showMessage(message, 'Scheduling...', false);
        try {
            // Something may have been saved for these days since the check
            const docs = await Promise.all(plan.map(row => dailyDoc(row.dateKey).get()));
            if (docs.some(doc => doc.exists) || plan.some(row => dateState(row.dateKey).state !== 'upcoming')) {
                await previewBatch();
                showMessage(message, 'The schedule changed since you checked, so the dates were worked out again. Please look them over.', true);
                return;
            }
            const batch = FirebaseDB.db.batch();
            plan.forEach(row => {
                const entry = {
                    word: row.word,
                    revealAt: firebase.firestore.Timestamp.fromDate(DailyChallenge.revealAtFor(row.dateKey)),
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    updatedBy: currentUser.uid
                };
                if (row.hint) entry.hint = row.hint;
                if (row.alsoAccept.length) entry.alsoAccept = row.alsoAccept;
                batch.set(dailyDoc(row.dateKey), entry);
            });
            await batch.commit();
            document.getElementById('batch-input').value = '';
            renderBatch([]);
            showMessage(message, `✅ ${plan.length} words scheduled, ${shortDate(plan[0].dateKey)} to ${shortDate(plan[plan.length - 1].dateKey)}. Open the Schedule tab to edit any day.`, false);
            loadPlanner();
            loadWordHistory();
            if (!hasUnsavedChanges()) loadSelectedEntry();
        } catch (error) {
            console.error('Error scheduling the batch:', error);
            showMessage(message, `Nothing was scheduled. ${describeError(error)}`, true);
            save.disabled = false;
        }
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

    // Recent and upcoming entries, newest date first
    async function loadWordHistory() {
        wordHistory.textContent = 'Loading...';
        try {
            const entries = (await fetchSchedule()).reverse().slice(0, 60);

            if (!entries.length) {
                wordHistory.innerHTML = '<p>No words have been scheduled yet.</p>';
                return;
            }

            const today = DailyChallenge.getDateKey();
            const list = document.createElement('ul');
            entries.forEach(doc => {
                const data = doc.data;
                const item = document.createElement('li');
                const label = doc.id > today ? ' (upcoming)' : doc.id === today ? ' (today)' : '';
                const word = data.word || `${TeluguWordList.getWordOfDay(doc.id)} (auto)`;

                const date = document.createElement('strong');
                date.textContent = `${doc.id}${label}: `;
                item.appendChild(date);
                const extras = Array.isArray(data.alsoAccept) && data.alsoAccept.length ? ` · ✔ also ${data.alsoAccept.join(', ')}` : '';
                item.appendChild(document.createTextNode(word + extras + (data.hint ? ` · 💡 ${data.hint}` : '')));
                item.style.cursor = 'pointer';
                item.title = 'Click to edit';
                item.addEventListener('click', () => selectDate(doc.id, { scroll: true }));
                list.appendChild(item);
            });
            wordHistory.innerHTML = '';
            wordHistory.appendChild(list);
        } catch (error) {
            wordHistory.textContent = describeError(error);
        }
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
            batch.set(dailyDoc(dateKey), entry, { merge: true });
        });

        try {
            await batch.commit();
            localStorage.removeItem(LEGACY_DAILY_WORDS_KEY);
            localStorage.removeItem(LEGACY_HINT_KEY);
            showMessage(message, `Uploaded ${Object.keys(entries).length} entries to Firestore.`, false);
            checkLegacyData();
            loadCurrentWord();
            loadWordHistory();
        } catch (error) {
            showMessage(message, describeError(error), true);
        }
    }

    // ============================================================================
    // WORD MANAGEMENT FUNCTIONS - FIRESTORE INTEGRATION
    // ============================================================================

    // Cache for Firestore words
    let firestoreWordsCache = null;

    // Get all words from Firestore (with cache)
    async function getAllFirestoreWords() {
        if (firestoreWordsCache) {
            return firestoreWordsCache;
        }

        // Try Firestore first
        if (FirebaseDB && FirebaseDB.isInitialized()) {
            try {
                const words = await FirestoreWords.fetchAllWords();
                firestoreWordsCache = words;
                return words;
            } catch (error) {
                console.error('Error fetching from Firestore:', error);
            }
        }

        // Fallback to localStorage custom words if Firestore unavailable
        const customWords = getCustomWordsFromLocalStorage();
        return customWords.map(word => ({
            word: word,
            category: 'Custom',
            units: TeluguUtils.splitTeluguWord(word).length,
            isTarget: false
        }));
    }

    // Get custom words from localStorage (fallback)
    function getCustomWordsFromLocalStorage() {
        const wordsJson = localStorage.getItem(CUSTOM_WORDS_KEY);
        return wordsJson ? JSON.parse(wordsJson) : [];
    }

    // Save custom words to localStorage (fallback)
    function saveCustomWordsToLocalStorage(words) {
        localStorage.setItem(CUSTOM_WORDS_KEY, JSON.stringify(words));
    }

    // Handle adding a manual word (with Firestore)
    async function handleAddManualWord() {
        const manualWordInput = document.getElementById('manual-word');
        const messageDiv = document.getElementById('manual-word-message');
        const word = manualWordInput.value.trim();

        if (!word) {
            messageDiv.textContent = 'Please enter a word';
            messageDiv.className = 'error-message';
            return;
        }

        // Normalize the word
        const normalizedWord = TeluguUtils.normalizeTeluguText(word);

        // Validate it's a Telugu word (2-5 units)
        if (!TeluguUtils.isTeluguWord(normalizedWord)) {
            messageDiv.textContent = `"${word}" has characters that aren't Telugu (often a look-alike from a Hindi keyboard). Retype it with a Telugu keyboard.`;
            messageDiv.className = 'error-message';
            return;
        }
        const wordParts = TeluguUtils.splitTeluguWord(normalizedWord);
        if (wordParts.length < 2 || wordParts.length > 5) {
            messageDiv.textContent = `Word must be 2-5 Telugu units (found ${wordParts.length} units)`;
            messageDiv.className = 'error-message';
            return;
        }

        // Show loading state
        messageDiv.textContent = 'Adding word...';
        messageDiv.className = 'success-message';

        // Try adding to Firestore first
        if (FirebaseDB && FirebaseDB.isInitialized()) {
            try {
                // Check if word already exists
                const existingWords = await getAllFirestoreWords();
                const wordExists = existingWords.some(w =>
                    TeluguUtils.normalizeTeluguText(w.word) === normalizedWord
                );

                if (wordExists) {
                    messageDiv.textContent = `"${normalizedWord}" already exists in the dictionary`;
                    messageDiv.className = 'error-message';
                    return;
                }

                // Add to Firestore
                const result = await FirestoreWords.addWord({
                    word: normalizedWord,
                    category: 'Custom',
                    units: wordParts.length,
                    isTarget: false
                });

                if (result.success) {
                    messageDiv.textContent = `✅ Added "${normalizedWord}" to Firestore (${wordParts.length} units)`;
                    messageDiv.className = 'success-message';
                    manualWordInput.value = '';

                    // Clear cache and refresh
                    firestoreWordsCache = null;
                    await updateWordCounts();
                    await displayCustomWords();

                    setTimeout(() => { messageDiv.textContent = ''; }, 3000);
                } else {
                    throw new Error(result.error || 'Unknown error');
                }
            } catch (error) {
                console.error('Firestore add failed:', error);
                messageDiv.textContent = `❌ Error: ${error.message}. Word not added.`;
                messageDiv.className = 'error-message';
            }
        } else {
            // Fallback to localStorage
            const customWords = getCustomWordsFromLocalStorage();

            if (customWords.some(w => TeluguUtils.normalizeTeluguText(w) === normalizedWord) ||
                TeluguWordList.mainWordList.some(w => TeluguUtils.normalizeTeluguText(w) === normalizedWord)) {
                messageDiv.textContent = `"${normalizedWord}" already exists`;
                messageDiv.className = 'error-message';
                return;
            }

            customWords.push(normalizedWord);
            saveCustomWordsToLocalStorage(customWords);

            messageDiv.textContent = `Added "${normalizedWord}" to localStorage (${wordParts.length} units)`;
            messageDiv.className = 'success-message';
            manualWordInput.value = '';

            updateWordCounts();
            displayCustomWords();

            setTimeout(() => { messageDiv.textContent = ''; }, 3000);
        }
    }

    // Handle adding bulk words (with Firestore)
    async function handleAddBulkWords() {
        const bulkWordsTextarea = document.getElementById('bulk-words');
        const messageDiv = document.getElementById('bulk-word-message');
        const input = bulkWordsTextarea.value.trim();

        if (!input) {
            messageDiv.textContent = 'Please enter words (one per line)';
            messageDiv.className = 'error-message';
            return;
        }

        // Split by newlines and filter empty lines
        const words = input.split('\n')
            .map(w => TeluguUtils.normalizeTeluguText(w.trim()))
            .filter(w => w.length > 0);

        if (words.length === 0) {
            messageDiv.textContent = 'No valid words found';
            messageDiv.className = 'error-message';
            return;
        }

        // Show loading state
        messageDiv.textContent = `Processing ${words.length} words...`;
        messageDiv.className = 'success-message';

        // Try Firestore batch add first
        if (FirebaseDB && FirebaseDB.isInitialized()) {
            try {
                const existingWords = await getAllFirestoreWords();
                const wordsToAdd = [];
                let skippedCount = 0;
                const errors = [];

                words.forEach(word => {
                    if (!TeluguUtils.isTeluguWord(word)) {
                        errors.push(`"${word}" - has non-Telugu characters`);
                        skippedCount++;
                        return;
                    }
                    // Validate word length
                    const wordParts = TeluguUtils.splitTeluguWord(word);
                    if (wordParts.length < 2 || wordParts.length > 5) {
                        errors.push(`"${word}" - invalid length (${wordParts.length} units)`);
                        skippedCount++;
                        return;
                    }

                    // Check if already exists
                    const wordExists = existingWords.some(w =>
                        TeluguUtils.normalizeTeluguText(w.word) === word
                    );

                    if (wordExists) {
                        skippedCount++;
                        return;
                    }

                    // Add to batch
                    wordsToAdd.push({
                        word: word,
                        category: 'Custom',
                        units: wordParts.length,
                        isTarget: false
                    });
                });

                if (wordsToAdd.length > 0) {
                    const result = await FirestoreWords.addWordsBatch(wordsToAdd);

                    if (result.success) {
                        let message = `✅ Added ${result.count} words to Firestore`;
                        if (skippedCount > 0) {
                            message += `, skipped ${skippedCount} duplicates/invalid`;
                        }
                        if (errors.length > 0 && errors.length <= 5) {
                            message += '\n' + errors.join(', ');
                        }

                        messageDiv.textContent = message;
                        messageDiv.className = 'success-message';
                        bulkWordsTextarea.value = '';

                        // Clear cache and refresh
                        firestoreWordsCache = null;
                        await updateWordCounts();
                        await displayCustomWords();
                    } else {
                        throw new Error(result.error || 'Batch add failed');
                    }
                } else {
                    messageDiv.textContent = `No new words to add (${skippedCount} duplicates/invalid)`;
                    messageDiv.className = 'error-message';
                }

                setTimeout(() => { messageDiv.textContent = ''; }, 5000);
            } catch (error) {
                console.error('Firestore batch add failed:', error);
                messageDiv.textContent = `❌ Error: ${error.message}`;
                messageDiv.className = 'error-message';
            }
        } else {
            // Fallback to localStorage
            const customWords = getCustomWordsFromLocalStorage();
            let addedCount = 0;
            let skippedCount = 0;
            const errors = [];

            words.forEach(word => {
                if (!TeluguUtils.isTeluguWord(word)) {
                    errors.push(`"${word}" - has non-Telugu characters`);
                    skippedCount++;
                    return;
                }
                const wordParts = TeluguUtils.splitTeluguWord(word);
                if (wordParts.length < 2 || wordParts.length > 5) {
                    errors.push(`"${word}" - invalid length (${wordParts.length} units)`);
                    skippedCount++;
                    return;
                }

                if (customWords.some(w => TeluguUtils.normalizeTeluguText(w) === word) ||
                    TeluguWordList.mainWordList.some(w => TeluguUtils.normalizeTeluguText(w) === word)) {
                    skippedCount++;
                    return;
                }

                customWords.push(word);
                addedCount++;
            });

            saveCustomWordsToLocalStorage(customWords);

            let message = `Added ${addedCount} words to localStorage`;
            if (skippedCount > 0) {
                message += `, skipped ${skippedCount} duplicates/invalid`;
            }

            messageDiv.textContent = message;
            messageDiv.className = addedCount > 0 ? 'success-message' : 'error-message';

            if (addedCount > 0) {
                bulkWordsTextarea.value = '';
            }

            updateWordCounts();
            displayCustomWords();

            setTimeout(() => { messageDiv.textContent = ''; }, 5000);
        }
    }

    // Handle clearing all custom words (Firestore-aware)
    async function handleClearCustomWords() {
        if (!confirm('Are you sure you want to clear all custom words? This cannot be undone.')) {
            return;
        }

        // For now, just clear localStorage (Firestore words remain in cloud)
        // In future, could delete all words with category='Custom' from Firestore
        localStorage.removeItem(CUSTOM_WORDS_KEY);

        // Update UI
        await updateWordCounts();
        await displayCustomWords();

        alert('All custom words have been cleared from localStorage.');
    }

    // Update word counts in the UI (async for Firestore)
    async function updateWordCounts() {
        const baseCount = TeluguWordList.mainWordList.length;

        // Try to get count from Firestore
        if (FirebaseDB && FirebaseDB.isInitialized()) {
            try {
                const allWords = await getAllFirestoreWords();
                const firestoreCount = allWords.length;
                const totalCount = baseCount + firestoreCount;

                document.getElementById('base-word-count').textContent = baseCount;
                document.getElementById('custom-word-count').textContent = firestoreCount;
                document.getElementById('total-word-count').textContent = totalCount;
            } catch (error) {
                console.error('Error updating counts:', error);
                // Fallback to localStorage
                const customCount = getCustomWordsFromLocalStorage().length;
                const totalCount = baseCount + customCount;

                document.getElementById('base-word-count').textContent = baseCount;
                document.getElementById('custom-word-count').textContent = customCount;
                document.getElementById('total-word-count').textContent = totalCount;
            }
        } else {
            // Use localStorage counts
            const customCount = getCustomWordsFromLocalStorage().length;
            const totalCount = baseCount + customCount;

            document.getElementById('base-word-count').textContent = baseCount;
            document.getElementById('custom-word-count').textContent = customCount;
            document.getElementById('total-word-count').textContent = totalCount;
        }
    }

    // Display custom words list (async for Firestore)
    async function displayCustomWords() {
        const listDiv = document.getElementById('custom-words-list');
        listDiv.innerHTML = '<p>Loading words...</p>';

        try {
            let wordsToDisplay = [];

            // Try Firestore first
            if (FirebaseDB && FirebaseDB.isInitialized()) {
                const allWords = await getAllFirestoreWords();
                wordsToDisplay = allWords.map(w => ({
                    word: w.word,
                    units: w.units,
                    id: w.id,
                    source: 'firestore'
                }));
            } else {
                // Fallback to localStorage
                const customWords = getCustomWordsFromLocalStorage();
                wordsToDisplay = customWords.map((word, index) => ({
                    word: word,
                    units: TeluguUtils.splitTeluguWord(word).length,
                    id: index,
                    source: 'localStorage'
                }));
            }

            if (wordsToDisplay.length === 0) {
                listDiv.innerHTML = '<p>No custom words added yet.</p>';
                return;
            }

            // Sort alphabetically
            wordsToDisplay.sort((a, b) => a.word.localeCompare(b.word));

            let html = '<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 5px;">';
            wordsToDisplay.forEach((item) => {
                html += `<div style="padding: 5px; background: #f5f5f5; border-radius: 3px; text-align: center;" title="${item.units} units">
                    ${item.word}
                    <button onclick="removeCustomWord('${item.id}', '${item.source}')" style="margin-left: 5px; padding: 2px 5px; font-size: 10px; background: #e74c3c;">×</button>
                </div>`;
            });
            html += '</div>';
            html += `<p style="margin-top: 10px; font-size: 12px; color: #666;">Total: ${wordsToDisplay.length} custom words</p>`;

            listDiv.innerHTML = html;
        } catch (error) {
            console.error('Error displaying words:', error);
            listDiv.innerHTML = '<p style="color: red;">Error loading words. Check console.</p>';
        }
    }

    // Remove a specific custom word (Firestore-aware)
    window.removeCustomWord = async function(id, source) {
        if (source === 'firestore') {
            if (!confirm('Remove this word from Firestore?')) {
                return;
            }

            try {
                const result = await FirestoreWords.deleteWord(id);
                if (result.success) {
                    // Clear cache and refresh
                    firestoreWordsCache = null;
                    await updateWordCounts();
                    await displayCustomWords();
                } else {
                    alert('Error removing word: ' + result.error);
                }
            } catch (error) {
                console.error('Error removing word:', error);
                alert('Error removing word. Check console.');
            }
        } else {
            // localStorage
            const customWords = getCustomWordsFromLocalStorage();
            const index = parseInt(id);
            const word = customWords[index];

            if (confirm(`Remove "${word}" from custom words?`)) {
                customWords.splice(index, 1);
                saveCustomWordsToLocalStorage(customWords);

                // Refresh displays
                await updateWordCounts();
                await displayCustomWords();
            }
        }
    };

    // Initialize when DOM is ready
    document.addEventListener('DOMContentLoaded', init);
})();