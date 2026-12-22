/**
 * learner-input.js
 * Learner typing level: type in English letters (on screen or on a physical
 * keyboard) and the tiles fill with Telugu as you go: amma -> అమ్మ.
 *
 * Keeps the English letters the player typed and asks the game to show
 * their Telugu (TeluguWordle.setGuessText). A preview line shows both, so the
 * player learns which Telugu letters their typing makes.
 */

const LearnerInput = (function() {
    const ROWS = [
        ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
        ['shift', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
        ['enter', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'backspace']
    ];

    // Shift gives capitals for the "hard" letters: T ట, D డ, N ణ, L ళ ...
    // It applies to the next letter only, like a phone keyboard.
    const SHIFT_NOTE = 'T ట · D డ · N ణ · L ళ · Sh ష · A ఆ';

    let buffer = '';
    let shift = false;
    let element = null;
    let latinEl = null;
    let teluguEl = null;
    let noteEl = null;

    function init(container, { onSwitchLevel } = {}) {
        element = document.createElement('div');
        element.className = 'learner-keyboard';

        const preview = document.createElement('div');
        preview.className = 'learner-preview';
        preview.innerHTML = `
            <div class="learner-preview-text" aria-live="polite">
                <span class="lp-latin"></span>
                <span class="lp-arrow">→</span>
                <span class="lp-telugu"></span>
                <span class="lp-note"></span>
            </div>
            <div class="level-switches">
                <button type="button" class="level-switch" data-switch-level="native" title="On-screen Telugu keyboard">అ తెలుగు</button>
                <button type="button" class="level-switch" data-switch-level="phone" title="My phone's own keyboard">📱</button>
            </div>`;
        latinEl = preview.querySelector('.lp-latin');
        teluguEl = preview.querySelector('.lp-telugu');
        noteEl = preview.querySelector('.lp-note');
        preview.querySelectorAll('[data-switch-level]').forEach(button => {
            button.addEventListener('click', () => onSwitchLevel && onSwitchLevel(button.dataset.switchLevel));
        });
        element.appendChild(preview);

        ROWS.forEach(row => {
            const rowEl = document.createElement('div');
            rowEl.className = 'keyboard-row';
            row.forEach(key => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'key latin-key';
                if (key === 'enter') {
                    button.classList.add('wide', 'enter');
                    button.textContent = 'Enter';
                } else if (key === 'backspace') {
                    button.classList.add('wide', 'backspace');
                    button.setAttribute('aria-label', 'Backspace');
                } else if (key === 'shift') {
                    button.classList.add('shift-key');
                    button.textContent = '⇧ ట';
                    button.title = 'Capital letter for hard sounds: T ట, D డ, N ణ, L ళ';
                    button.setAttribute('aria-label', 'Shift: capital letter');
                    button.setAttribute('aria-pressed', 'false');
                } else {
                    button.textContent = key;
                }
                button.dataset.latin = key;
                rowEl.appendChild(button);
            });
            element.appendChild(rowEl);
        });

        element.addEventListener('click', event => {
            const key = event.target.closest('[data-latin]');
            if (key) handleKey(key.dataset.latin);
        });

        // The game clears the guess after each submitted row
        document.addEventListener('wordulu:guess-done', () => {
            buffer = '';
            render();
        });

        container.appendChild(element);
        render();
    }

    /**
     * Handle one key: a letter (a-z, A-Z), 'enter' or 'backspace'.
     */
    function handleKey(key) {
        if (key === 'shift') {
            setShift(!shift);
            render();
            return;
        }
        // An on-screen letter after Shift becomes a capital
        if (shift && /^[a-z]$/.test(key)) {
            key = key.toUpperCase();
        }
        if (/^[a-zA-Z]$/.test(key) || key === 'enter') {
            setShift(false);
        }

        if (key === 'enter') {
            TeluguWordle.handleKeyInput('enter');
            return;
        }
        if (key === 'backspace') {
            if (!buffer) return;
            buffer = buffer.slice(0, -1);
            showInTiles(buffer);
            render();
            return;
        }
        if (!/^[a-zA-Z]$/.test(key)) return;

        const next = buffer + key;
        // Refuse a letter that would need more tiles than the word has
        if (showInTiles(next)) {
            buffer = next;
        } else {
            flash();
        }
        render();
    }

    function setShift(on) {
        shift = on;
        if (!element) return;
        element.classList.toggle('shifted', on);
        element.querySelectorAll('.latin-key[data-latin]').forEach(button => {
            const key = button.dataset.latin;
            if (key === 'shift') {
                button.setAttribute('aria-pressed', on ? 'true' : 'false');
            } else if (key.length === 1) {
                button.textContent = on ? key.toUpperCase() : key;
            }
        });
    }

    function render() {
        if (!element) return;
        if (shift) {
            // Teach what the capitals do while Shift is on
            const result = buffer ? match(buffer) : null;
            latinEl.textContent = buffer;
            teluguEl.textContent = result ? result.shown : '';
            noteEl.textContent = SHIFT_NOTE;
            element.classList.toggle('is-empty', !buffer);
            return;
        }
        if (!buffer) {
            latinEl.textContent = 'amma';
            teluguEl.textContent = 'అమ్మ';
            noteEl.textContent = '← type in English';
            element.classList.add('is-empty');
            return;
        }
        const result = match(buffer);
        element.classList.remove('is-empty');
        latinEl.textContent = buffer;
        teluguEl.textContent = result.shown;
        noteEl.textContent = result.inDictionary && result.shown === result.telugu ? '✓' : '';
    }

    function showInTiles(latin) {
        const { telugu, shown } = match(latin);
        return TeluguWordle.setGuessText(telugu, shown);
    }

    function match(latin) {
        return TeluguTranslit.bestMatch(latin, TeluguWordle.getWordLength());
    }

    function flash() {
        element.classList.remove('flash');
        void element.offsetWidth; // restart the animation
        element.classList.add('flash');
    }

    /** Forget what was typed (e.g. when switching typing level) */
    function reset() {
        buffer = '';
        setShift(false);
        render();
    }

    return {
        init,
        handleKey,
        reset
    };
})();
