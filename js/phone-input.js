/**
 * phone-input.js
 * "My phone's keyboard" typing level: a text box docked above the phone's
 * own keyboard. Players type with whatever keyboard they already use:
 *  - a Telugu keyboard (Gboard Telugu, SwiftKey, iOS Telugu...) types
 *    Telugu straight into the tiles
 *  - an English keyboard is turned into Telugu as they type (amma -> అమ్మ)
 * The tiles and a preview line show the word as it forms, before Enter.
 */

const PhoneInput = (function() {
    const TELUGU_CHAR = /[\u0C00-\u0C7F]/;
    const LATIN_CHAR = /[a-zA-Z]/;

    let element = null;
    let field = null;
    let previewEl = null;
    let noteEl = null;
    let composing = false;
    let fits = true;

    function init(container, { onSwitchLevel } = {}) {
        element = document.createElement('div');
        element.className = 'phone-input';
        element.innerHTML = `
            <form class="phone-form" autocomplete="off">
                <input type="text" class="phone-field" inputmode="text" enterkeyhint="go"
                    autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                    aria-label="Type your guess in Telugu or English letters"
                    placeholder="ఇక్కడ టైప్ చేయండి · type here">
                <button type="submit" class="key enter phone-enter">Enter</button>
            </form>
            <div class="phone-status">
                <div class="phone-preview" aria-live="polite">
                    <span class="pp-telugu"></span>
                    <span class="pp-note"></span>
                </div>
                <div class="level-switches">
                    <button type="button" class="level-switch" data-switch-level="native" title="On-screen Telugu keyboard">అ తెలుగు</button>
                    <button type="button" class="level-switch" data-switch-level="learner" title="On-screen English letters (amma → అమ్మ)">ABC</button>
                </div>
            </div>`;

        field = element.querySelector('.phone-field');
        previewEl = element.querySelector('.pp-telugu');
        noteEl = element.querySelector('.pp-note');

        const form = element.querySelector('.phone-form');
        form.addEventListener('submit', event => {
            event.preventDefault();
            submit();
        });
        // Keep the phone keyboard open when Enter is tapped
        element.querySelector('.phone-enter').addEventListener('pointerdown', event => event.preventDefault());
        element.querySelectorAll('[data-switch-level]').forEach(button => {
            button.addEventListener('click', () => onSwitchLevel && onSwitchLevel(button.dataset.switchLevel));
        });

        // Telugu keyboards compose letters before committing them; show the
        // tiles as they form, but only tidy the box once a letter is done
        field.addEventListener('compositionstart', () => { composing = true; });
        field.addEventListener('compositionend', () => { composing = false; update(); });
        field.addEventListener('input', update);

        // The game clears the guess after each submitted row
        document.addEventListener('wordulu:guess-done', () => {
            field.value = '';
            update();
        });

        // Tapping the board brings the keyboard back
        const board = document.getElementById('game-board');
        if (board) board.addEventListener('click', () => { if (isActive()) focus(); });

        container.appendChild(element);
        setupViewport();
        render('', null);
    }

    function isActive() {
        return document.body.classList.contains('level-phone');
    }

    /**
     * Work out the Telugu word from what is in the box.
     * Telugu letters pass straight through; English letters are transliterated.
     * @returns {{telugu: string, shown: string, fromLatin: boolean, inDictionary: boolean}}
     */
    function read(value) {
        if (TELUGU_CHAR.test(value)) {
            // Keep only Telugu (plus the joiners some keyboards use)
            const telugu = TeluguUtils.normalizeTeluguText(value.replace(/[^\u0C00-\u0C7F\u200C\u200D]/g, ''));
            return { telugu, shown: telugu, fromLatin: false, inDictionary: TeluguWordList.isValidWord(telugu) };
        }
        const latin = value.replace(/[^a-zA-Z]/g, '');
        if (!latin) return { telugu: '', shown: '', fromLatin: false, inDictionary: false };
        const match = TeluguTranslit.bestMatch(latin, TeluguWordle.getWordLength());
        return { telugu: match.telugu, shown: match.shown, fromLatin: true, inDictionary: match.inDictionary && match.shown === match.telugu };
    }

    function update() {
        const result = read(field.value);
        fits = TeluguWordle.setGuessText(result.telugu, result.shown) || !result.telugu;
        if (!fits) {
            // Too many letters for the grid: show the first ones and say so
            const units = TeluguUtils.splitTeluguWord(result.telugu);
            TeluguWordle.setGuessText(units.slice(0, TeluguWordle.getWordLength()).join(''));
        }
        render(field.value, result, fits);
    }

    function render(value, result) {
        if (!element) return;
        const length = TeluguWordle.getWordLength();
        element.classList.toggle('too-long', !fits);
        if (!value || !result || !result.telugu) {
            element.classList.add('is-empty');
            previewEl.textContent = '';
            noteEl.textContent = `${length} అక్షరాలు · ${length} letters`;
            return;
        }
        element.classList.remove('is-empty');
        const units = TeluguUtils.splitTeluguWord(result.telugu).length;
        previewEl.textContent = result.fromLatin ? `${value.replace(/[^a-zA-Z]/g, '')} → ${result.shown}` : result.telugu;
        noteEl.textContent = !fits ? `${units}/${length}: చాలా పొడవు · too long`
            : `${units}/${length}${result.inDictionary ? ' ✓' : ''}`;
    }

    function submit() {
        if (composing) return; // let the keyboard finish the letter first
        update();
        if (!fits) {
            // Don't submit a cut-off word
            element.classList.remove('flash');
            void element.offsetWidth; // restart the animation
            element.classList.add('flash');
            return;
        }
        TeluguWordle.handleKeyInput('enter');
    }

    function focus() {
        if (field && document.activeElement !== field && !document.querySelector('.modal.show')) {
            field.focus({ preventScroll: true });
        }
    }

    /** Forget what was typed (e.g. when switching typing level) */
    function reset() {
        if (!field) return;
        field.value = '';
        composing = false;
        fits = true;
        render('', null);
    }

    /**
     * Keep the board visible above the phone keyboard.
     * Android Chrome shrinks the page itself (viewport meta
     * interactive-widget=resizes-content). iOS Safari doesn't: it slides the
     * page up instead, so fit the page to the visible area while typing.
     */
    function setupViewport() {
        const vv = window.visualViewport;
        if (!vv) return;
        const fit = () => {
            if (!isActive() || document.activeElement !== field) {
                document.body.style.height = '';
                document.body.classList.remove('phone-typing');
                return;
            }
            const keyboardOpen = vv.height < window.innerHeight - 80;
            document.body.classList.toggle('phone-typing', keyboardOpen);
            document.body.style.height = keyboardOpen ? `${Math.round(vv.height)}px` : '';
            if (keyboardOpen && (window.scrollY || vv.offsetTop)) window.scrollTo(0, 0);
        };
        vv.addEventListener('resize', fit);
        vv.addEventListener('scroll', fit);
        field.addEventListener('focus', () => setTimeout(fit, 50));
        field.addEventListener('blur', () => setTimeout(fit, 50));
    }

    return {
        init,
        reset,
        focus,
        read
    };
})();
