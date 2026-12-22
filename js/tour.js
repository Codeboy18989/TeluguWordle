/**
 * tour.js
 * A new player's first minute:
 *  1. A tiny two-letter practice puzzle (anna, then amma). A pointer shows
 *     exactly which key to tap, and the colours are explained as they appear.
 *  2. Then today's real word, with the screen kept simple: buttons a new
 *     player doesn't need yet stay hidden, and one short tip appears at the
 *     moment it is useful (first typing, first yellow, first clue).
 */

const Tour = (function() {
    const STATE_KEY = 'wordulu_tour'; // 'first-game' until the first game ends, then 'done'

    const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

    // Each guess: the English letters to type, and the tiles after each one
    const GUESSES = [
        { latin: 'anna', meaning: 'brother', frames: [['అ'], ['అ', 'న్'], ['అ', 'న్న్'], ['అ', 'న్న']], statuses: ['correct', 'absent'] },
        { latin: 'amma', meaning: 'mother', frames: [['అ'], ['అ', 'మ్'], ['అ', 'మ్మ్'], ['అ', 'మ్మ']], statuses: ['correct', 'correct'] }
    ];

    let root = null;
    let row = 0;
    let typed = 0;
    let waiting = 'keys';   // 'keys' | 'enter' | 'busy' | 'next' | 'done'
    let run = 0;            // changes whenever the practice (re)starts or closes
    let level = 'phone';
    let options = {};

    function read() {
        try { return localStorage.getItem(STATE_KEY); } catch (e) { return null; }
    }

    function save(value) {
        try { localStorage.setItem(STATE_KEY, value); } catch (e) { /* private mode */ }
    }

    // ---------------------------------------------------------------------
    // 1. The practice puzzle
    // ---------------------------------------------------------------------

    function build() {
        root = document.createElement('div');
        root.id = 'tour';
        root.className = 'modal tour hidden'; // "modal show" also pauses the game's own typing
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-label', 'Practice puzzle');
        document.body.appendChild(root);

        root.addEventListener('click', event => {
            const key = event.target.closest('[data-tour-key]');
            if (key) press(key.dataset.tourKey);
            if (event.target.closest('[data-tour-next]')) secondGuess();
            if (event.target.closest('[data-tour-skip]')) finish(true);
            if (event.target.closest('[data-tour-play]')) finish(false);
            const choice = event.target.closest('[data-tour-level]');
            if (choice) {
                level = choice.dataset.tourLevel;
                root.querySelectorAll('[data-tour-level]').forEach(el =>
                    el.setAttribute('aria-pressed', el === choice ? 'true' : 'false'));
            }
        });

        document.addEventListener('keydown', event => {
            if (!isOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key === 'Escape') { finish(true); return; }
            // Enter on a focused button should press that button
            if (event.key === 'Enter' && waiting !== 'enter') return;
            if (event.key === 'Enter') { event.preventDefault(); press('enter'); }
            else if (/^[a-z]$/i.test(event.key)) press(event.key.toLowerCase());
        });
    }

    function isOpen() {
        return !!root && root.classList.contains('show');
    }

    /**
     * @param {{level: string, onDone: function(string|null)}} opts
     *   onDone gets the chosen typing level, or null when skipped
     */
    function start(opts = {}) {
        if (!root) build();
        options = opts;
        level = opts.level || 'phone';
        run++;
        row = 0;
        typed = 0;
        root.innerHTML = `
            <div class="tour-card">
                <button type="button" class="tour-skip" data-tour-skip>Skip</button>
                <div class="tour-say" aria-live="polite"></div>
                <div class="tour-board">
                    ${GUESSES.map((g, r) => `
                    <div class="tour-row" data-tour-row="${r}">
                        ${[0, 1].map(c => `<div class="tour-cell"><div class="tile" data-tour-tile="${c}">${r === 0 ? '<span class="tour-q">?</span>' : ''}</div><div class="tour-tip"></div></div>`).join('')}
                    </div>`).join('')}
                </div>
                <div class="tour-bottom">
                    <div class="tour-word" aria-hidden="true"></div>
                    <div class="tour-keys">
                        ${ROWS.map((keys, i) => `<div class="tour-key-row">
                            ${i === 2 ? '<button type="button" class="tour-key tour-enter" data-tour-key="enter">Enter</button>' : ''}
                            ${[...keys].map(k => `<button type="button" class="tour-key" data-tour-key="${k}">${k}</button>`).join('')}
                        </div>`).join('')}
                    </div>
                </div>
            </div>`;
        root.classList.remove('hidden');
        root.classList.add('show');
        say('Guess the secret word 🤫', 'Start with <b>anna</b> (brother). Tap the glowing key.');
        askForKeys();
    }

    function say(title, line = '') {
        root.querySelector('.tour-say').innerHTML = `<strong>${title}</strong>${line ? `<span>${line}</span>` : ''}`;
    }

    // Show the word to type, and point at the next key
    function askForKeys() {
        const guess = GUESSES[row];
        waiting = typed < guess.latin.length ? 'keys' : 'enter';
        root.querySelector('.tour-word').innerHTML = [...guess.latin]
            .map((ch, i) => `<span class="${i < typed ? 'done' : i === typed ? 'now' : ''}">${ch}</span>`).join('');
        point(waiting === 'keys' ? guess.latin[typed] : 'enter');
    }

    function point(name) {
        root.querySelectorAll('.tour-key').forEach(key => key.classList.toggle('point', key.dataset.tourKey === name));
    }

    function tiles(r) {
        return root.querySelectorAll(`[data-tour-row="${r}"] .tile`);
    }

    function press(name) {
        if (waiting !== 'keys' && waiting !== 'enter') return;
        const wanted = waiting === 'enter' ? 'enter' : GUESSES[row].latin[typed];
        if (name !== wanted) {
            // Nudge the right key instead of accepting the wrong one
            const key = root.querySelector(`[data-tour-key="${wanted}"]`);
            key.classList.remove('nudge');
            void key.offsetWidth; // restart the animation
            key.classList.add('nudge');
            return;
        }
        if (name === 'enter') { reveal(); return; }

        const frame = GUESSES[row].frames[typed];
        tiles(row).forEach((tile, i) => {
            const letter = frame[i] || '';
            if (tile.textContent === letter) return;
            tile.textContent = letter;
            tile.classList.toggle('filled', !!letter);
        });
        typed++;
        askForKeys();
        if (waiting === 'enter') say('Your letters became Telugu ✨', 'Now tap <b>Enter</b>.');
    }

    async function reveal() {
        const mine = run;
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        const guess = GUESSES[row];
        waiting = 'busy';
        point(null);
        const rowTiles = tiles(row);
        for (let i = 0; i < rowTiles.length; i++) {
            rowTiles[i].classList.add('reveal');
            await wait(150);
            if (mine !== run) return;
            rowTiles[i].classList.add(guess.statuses[i]);
            await wait(250);
            if (mine !== run) return;
        }
        if (row === 0) {
            const tips = root.querySelectorAll('[data-tour-row="0"] .tour-tip');
            tips[0].innerHTML = '<b>✓</b> Right letter, right spot';
            tips[1].innerHTML = '<b>✕</b> Not in the word';
            tips.forEach(tip => tip.classList.add('visible'));
            say('The colours are your clues');
            waiting = 'next';
            root.querySelector('.tour-bottom').classList.add('asking');
            showButton('<button type="button" class="tour-main" data-tour-next>Next →</button>');
        } else {
            win();
        }
    }

    function showButton(html) {
        let box = root.querySelector('.tour-action');
        if (!box) {
            box = document.createElement('div');
            box.className = 'tour-action';
            root.querySelector('.tour-bottom').appendChild(box);
        }
        box.innerHTML = html;
        const main = box.querySelector('.tour-main');
        if (main) main.focus({ preventScroll: true });
    }

    function secondGuess() {
        if (waiting !== 'next') return;
        row = 1;
        typed = 0;
        root.querySelector('.tour-action').remove();
        root.querySelector('.tour-bottom').classList.remove('asking');
        root.querySelectorAll('.tour-tip').forEach(tip => tip.classList.remove('visible'));
        say('So it starts with అ', '💡 Clue: the first person you ever called. Type <b>amma</b>.');
        askForKeys();
    }

    function win() {
        waiting = 'done';
        tiles(1).forEach((tile, i) => {
            tile.style.setProperty('--animation-order', i);
            tile.classList.add('dance');
        });
        root.querySelector('.tour-card').classList.add('won');
        root.querySelector('.tour-skip').hidden = true;
        const length = TeluguWordle.getWordLength();
        say('You got it! 🎉', options.practice ? 'అమ్మ means mother.' : `Today's word has <b>${length} letters</b>. You get 6 tries.`);
        root.querySelector('.tour-bottom').classList.add('asking');
        const choices = Object.entries(options.levels || {}).map(([id, l]) => `
            <button type="button" class="tour-level" data-tour-level="${id}" aria-pressed="${id === level}">
                <span>${l.icon}</span>${l.short}</button>`).join('');
        showButton(options.practice
            ? '<button type="button" class="tour-main" data-tour-play>Back to the game</button>'
            : `<p class="tour-ask">Type with</p><div class="tour-levels">${choices}</div>
               <button type="button" class="tour-main" data-tour-play>Play today's word ▶</button>`);
    }

    function finish(skipped) {
        if (!isOpen()) return;
        run++; // stops a reveal that is still running
        waiting = 'busy';
        root.classList.remove('show');
        root.classList.add('hidden');
        if (options.onDone) options.onDone(skipped ? null : level);
    }

    // ---------------------------------------------------------------------
    // 2. The first real game: one tip at a time
    // ---------------------------------------------------------------------

    let tip = null;
    let tipTimer = null;
    let clueTipShown = false;
    let yellowTipShown = false;

    function hideTip() {
        clearTimeout(tipTimer);
        if (tip) tip.remove();
        tip = null;
    }

    /** A small bubble with an arrow pointing at an element. */
    function showTip(target, html, { side = 'above', duration = 0 } = {}) {
        hideTip();
        if (!target || !target.getClientRects().length) return;
        tip = document.createElement('div');
        tip.className = `coach-tip ${side}`;
        tip.setAttribute('role', 'status');
        tip.innerHTML = html;
        document.body.appendChild(tip);

        const place = () => {
            if (!tip) return;
            const at = target.getBoundingClientRect();
            const box = tip.getBoundingClientRect();
            const left = Math.min(Math.max(8, at.left + at.width / 2 - box.width / 2), window.innerWidth - box.width - 8);
            tip.style.left = `${left}px`;
            tip.style.top = `${side === 'above' ? at.top - box.height - 10 : at.bottom + 10}px`;
            tip.style.setProperty('--arrow', `${at.left + at.width / 2 - left}px`);
        };
        place();
        tip.reposition = place;
        tip.addEventListener('click', hideTip);
        if (duration) tipTimer = setTimeout(hideTip, duration);
    }

    function inFirstGame() {
        return read() === 'first-game';
    }

    /** Hide what a new player doesn't need yet. */
    function applyStage() {
        const first = inFirstGame();
        document.body.classList.toggle('first-game', first);
        document.body.classList.toggle('first-guess', first && TeluguWordle.getProgress().guesses === 0);
    }

    function inputElement() {
        return [...document.querySelectorAll('.phone-form, .learner-preview, #keyboard-container .keyboard')]
            .find(el => el.getClientRects().length);
    }

    function beginFirstGame() {
        save('first-game');
        applyStage();
        // Let the chosen keyboard open before pointing at it
        setTimeout(() => {
            if (TeluguWordle.getProgress().guesses || document.querySelector('.modal.show')) return;
            showTip(inputElement(), `<b>Your turn!</b> Type any ${TeluguWordle.getWordLength()}-letter Telugu word.<br>Any word is a good first guess.`);
        }, 600);
    }

    function afterGuess() {
        hideTip();
        if (!inFirstGame()) return;
        const { status, guesses } = TeluguWordle.getProgress();
        if (status !== 'playing') {
            save('done');
            applyStage();
            return;
        }
        applyStage();

        const last = document.querySelector(`#game-board .row[data-row="${guesses - 1}"]`);
        const yellow = last && last.querySelector('.tile.present:not(.partial)');
        // The game explains a yellow with a green corner itself
        if (last && last.querySelector('.tile.partial')) return;
        if (yellow && !yellowTipShown) {
            yellowTipShown = true;
            showTip(yellow, `<b>Yellow:</b> ${yellow.textContent} is in the word, but in another spot.`, { side: 'below', duration: 7000 });
            return;
        }
        // From the second guess on, point out the clue (once)
        const hint = document.getElementById('hint-button');
        if (guesses >= 2 && !clueTipShown && hint && hint.getClientRects().length && hint.classList.contains('has-hint')) {
            clueTipShown = true;
            showTip(hint, '<b>Stuck?</b> Tap for a clue.', { side: 'below', duration: 7000 });
        }
    }

    function init() {
        applyStage();
        document.addEventListener('wordulu:guess-done', afterGuess);
        // Typing, or opening anything, means the tip has done its job
        document.addEventListener('input', hideTip);
        document.addEventListener('keydown', event => { if (event.key.length === 1) hideTip(); });
        document.getElementById('keyboard-container').addEventListener('click', event => {
            if (event.target.closest('.key')) hideTip();
        });
        document.querySelector('header').addEventListener('click', hideTip);
        const reposition = () => { if (tip) tip.reposition(); };
        window.addEventListener('resize', reposition);
        if (window.visualViewport) window.visualViewport.addEventListener('resize', reposition);
    }

    return { init, start, beginFirstGame, isOpen };
})();
