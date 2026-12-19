/**
 * yesterday.js
 * Shows returning players yesterday's answer (and its clue), so anyone who
 * didn't solve it learns the word. Shown once per day and dismissible.
 */

const Yesterday = (function() {
    const SEEN_KEY = 'wordulu_yesterday_seen';

    function storageGet(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    function storageSet(key, value) {
        try { localStorage.setItem(key, value); } catch (e) { /* private mode */ }
    }

    /**
     * @param {object|null} savedState - the saved game, read BEFORE today's
     *   game replaces it (it may still be yesterday's game)
     */
    async function show(savedState) {
        const yesterdayKey = DailyChallenge.previousDateKey(DailyChallenge.getDateKey());
        if (storageGet(SEEN_KEY) === yesterdayKey) return;

        // Only for people who have played before; first-time visitors don't
        // need yesterday's answer
        const stats = GameStorage.getStatistics();
        const playedYesterday = savedState && savedState.date === yesterdayKey;
        if (!playedYesterday && !(stats && stats.gamesPlayed > 0)) return;

        const puzzle = await DailyChallenge.load({ date: yesterdayKey });
        // The word they actually played (it can differ if the admin changed
        // it mid-day after they started)
        const word = playedYesterday && savedState.targetWord ? savedState.targetWord : puzzle.word;

        let outcome = '';
        if (playedYesterday) {
            const tries = Array.isArray(savedState.guesses) ? savedState.guesses.length : 0;
            outcome = savedState.gameStatus === 'won' ? `🎉 మీరు ${tries} ప్రయత్నాల్లో గెలిచారు (You got it in ${tries})`
                : savedState.gameStatus === 'lost' ? 'ఈ రోజు మళ్ళీ ప్రయత్నించండి! (Try again today!)'
                : 'మీరు పూర్తి చేయలేదు (You didn\'t finish it)';
        }

        render({ word, hint: puzzle.word === word ? puzzle.hint : '', alsoAccept: puzzle.word === word ? puzzle.alsoAccept : [], outcome, yesterdayKey });
    }

    function render({ word, hint, alsoAccept, outcome, yesterdayKey }) {
        const card = document.createElement('div');
        card.id = 'yesterday-card';
        card.className = 'yesterday-card';
        card.setAttribute('role', 'status');

        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'yesterday-close';
        close.setAttribute('aria-label', 'Close');
        close.innerHTML = '&times;';

        const label = document.createElement('div');
        label.className = 'yesterday-label';
        label.textContent = 'నిన్నటి పదం · Yesterday\'s word';

        const wordEl = document.createElement('div');
        wordEl.className = 'yesterday-word';
        wordEl.textContent = word;

        card.append(close, label, wordEl);

        if (hint) {
            const hintEl = document.createElement('div');
            hintEl.className = 'yesterday-hint';
            hintEl.textContent = `💡 ${hint}`;
            card.appendChild(hintEl);
        }
        if (alsoAccept && alsoAccept.length) {
            const extra = document.createElement('div');
            extra.className = 'yesterday-extra';
            extra.textContent = `Also accepted: ${alsoAccept.join(', ')}`;
            card.appendChild(extra);
        }
        if (outcome) {
            const out = document.createElement('div');
            out.className = 'yesterday-outcome';
            out.textContent = outcome;
            card.appendChild(out);
        }

        const dismiss = () => {
            storageSet(SEEN_KEY, yesterdayKey);
            card.classList.remove('show');
            setTimeout(() => card.remove(), 300);
        };
        close.addEventListener('click', dismiss);

        // Sits under the modals (how-to, results), so it waits behind them
        document.body.appendChild(card);
        requestAnimationFrame(() => card.classList.add('show'));
    }

    return { show };
})();
