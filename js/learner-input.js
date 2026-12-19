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
        ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
        ['enter', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'backspace']
    ];

    let buffer = '';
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
            <button type="button" class="level-switch" title="Use the Telugu keyboard">అ తెలుగు</button>`;
        latinEl = preview.querySelector('.lp-latin');
        teluguEl = preview.querySelector('.lp-telugu');
        noteEl = preview.querySelector('.lp-note');
        preview.querySelector('.level-switch').addEventListener('click', () => onSwitchLevel && onSwitchLevel('native'));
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
        if (key === 'enter') {
            TeluguWordle.handleKeyInput('enter');
            return;
        }
        if (key === 'backspace') {
            if (!buffer) return;
            buffer = buffer.slice(0, -1);
            TeluguWordle.setGuessText(match(buffer).telugu);
            render();
            return;
        }
        if (!/^[a-zA-Z]$/.test(key)) return;

        const next = buffer + key;
        // Refuse a letter that would need more tiles than the word has
        if (TeluguWordle.setGuessText(match(next).telugu)) {
            buffer = next;
        } else {
            flash();
        }
        render();
    }

    function render() {
        if (!element) return;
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
        teluguEl.textContent = result.telugu;
        noteEl.textContent = result.inDictionary ? '✓' : '';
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
        render();
    }

    return {
        init,
        handleKey,
        reset
    };
})();
