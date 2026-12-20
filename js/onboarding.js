/**
 * onboarding.js
 * - Typing levels: Native (Telugu keyboard) or Learner (English letters)
 * - The short "how to play" with a looping example of a real puzzle being
 *   solved in two guesses (shown on the first visit, and from the ? button)
 * - The settings (⚙️) screen, where the typing level can be changed
 */

const Onboarding = (function() {
    // The phone's own keyboard comes first and is the default; the two
    // on-screen keyboards are there for anyone who wants them
    const LEVELS = {
        phone: {
            icon: '📱',
            title: 'నా ఫోన్ కీబోర్డ్',
            subtitle: "My phone's keyboard · Telugu or English"
        },
        native: {
            icon: 'అ',
            title: 'తెలుగు కీబోర్డ్',
            subtitle: 'Native · Telugu letters'
        },
        learner: {
            icon: 'A',
            title: 'English letters',
            subtitle: 'Learner · amma → అమ్మ'
        }
    };

    // The example: today's word is తెలుగు. Guess 1 తలుపు (door), guess 2 తెలుగు.
    const DEMO = [
        { latin: 'talupu', letters: ['త', 'లు', 'పు'], statuses: ['present', 'correct', 'absent'], partials: ['త', null, null],
          caption: 'త: హల్లు సరైనది (మూలలో), గుర్తు వేరు · లు సరైన చోటు<br><em>Right consonant (in the corner), different vowel sign · right spot</em>' },
        { latin: 'telugu', letters: ['తె', 'లు', 'గు'], statuses: ['correct', 'correct', 'correct'],
          caption: '🎉 తెలుగు! రెండో ప్రయత్నంలో గెలిచారు<br><em>Solved in two tries</em>' }
    ];

    let demoRun = 0;

    // Green corner badge on a "right consonant, wrong sign" tile
    function setPartial(tile, row, j) {
        const base = row.partials && row.partials[j];
        if (!base) return;
        tile.classList.add('partial');
        tile.dataset.base = base;
    }

    function getLevel() {
        const level = GameStorage.getSettings().inputLevel;
        return LEVELS[level] ? level : 'phone';
    }

    function hasChosenLevel() {
        return !!LEVELS[GameStorage.getSettings().inputLevel];
    }

    function setLevel(level) {
        if (!LEVELS[level]) return;
        const settings = GameStorage.getSettings();
        const changed = settings.inputLevel !== level;
        settings.inputLevel = level;
        GameStorage.saveSettings(settings);
        if (changed) {
            // The half-typed row was typed the other way, so start it again
            TeluguWordle.setGuessText('');
            LearnerInput.reset();
            PhoneInput.reset();
        }
        applyLevel();
        // Open the phone keyboard straight away (needs this tap to allow it)
        if (level === 'phone') PhoneInput.focus();
    }

    function applyLevel() {
        const level = getLevel();
        document.body.classList.toggle('level-learner', level === 'learner');
        document.body.classList.toggle('level-native', level === 'native');
        document.body.classList.toggle('level-phone', level === 'phone');
        document.querySelectorAll('.level-option').forEach(option => {
            const selected = option.dataset.level === level;
            option.classList.toggle('selected', selected);
            option.setAttribute('aria-pressed', selected ? 'true' : 'false');
        });
        const demo = document.getElementById('howto-demo');
        if (demo) demo.classList.toggle('show-latin', level === 'learner');
    }

    function renderLevelPickers() {
        document.querySelectorAll('[data-level-picker]').forEach(container => {
            container.innerHTML = '';
            for (const [id, level] of Object.entries(LEVELS)) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'level-option';
                button.dataset.level = id;
                button.innerHTML = `
                    <span class="level-icon">${level.icon}</span>
                    <span class="level-text"><strong>${level.title}</strong><em>${level.subtitle}</em></span>`;
                button.addEventListener('click', () => {
                    closeModal(container.closest('.modal'));
                    setLevel(id);
                });
                container.appendChild(button);
            }
        });
    }

    // ---------------------------------------------------------------------
    // Modals
    // ---------------------------------------------------------------------

    function openModal(modal) {
        if (!modal) return;
        modal.classList.remove('hidden');
        modal.classList.add('show');
    }

    function closeModal(modal) {
        if (!modal) return;
        modal.classList.remove('show');
        setTimeout(() => modal.classList.add('hidden'), 300);
    }

    function openHelp() {
        const modal = document.getElementById('help-modal');
        openModal(modal);
        playDemo();
    }

    // ---------------------------------------------------------------------
    // The example puzzle animation
    // ---------------------------------------------------------------------

    function buildDemo(container) {
        container.innerHTML = '';
        DEMO.forEach((row, i) => {
            const rowEl = document.createElement('div');
            rowEl.className = 'demo-row';
            rowEl.innerHTML = `
                <span class="demo-latin" data-latin="${row.latin}"></span>
                <div class="row">${row.letters.map(() => '<div class="tile"></div>').join('')}</div>`;
            container.appendChild(rowEl);
            const caption = document.createElement('p');
            caption.className = 'demo-caption';
            caption.dataset.step = i;
            caption.innerHTML = row.caption;
            container.appendChild(caption);
        });
    }

    function showFinalDemo(container) {
        container.querySelectorAll('.demo-row').forEach((rowEl, i) => {
            rowEl.querySelector('.demo-latin').textContent = DEMO[i].latin;
            rowEl.querySelectorAll('.tile').forEach((tile, j) => {
                tile.textContent = DEMO[i].letters[j];
                tile.className = `tile filled ${DEMO[i].statuses[j]}`;
                setPartial(tile, DEMO[i], j);
            });
        });
        container.querySelectorAll('.demo-caption').forEach(c => c.classList.add('visible'));
    }

    async function playDemo() {
        const container = document.getElementById('howto-demo');
        const modal = document.getElementById('help-modal');
        if (!container) return;
        const run = ++demoRun;
        buildDemo(container);

        const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduceMotion) {
            showFinalDemo(container);
            return;
        }

        const alive = () => run === demoRun && modal.classList.contains('show');
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

        while (alive()) {
            buildDemo(container);
            await wait(500);
            const rows = container.querySelectorAll('.demo-row');
            for (let i = 0; i < DEMO.length && alive(); i++) {
                const tiles = rows[i].querySelectorAll('.tile');
                const latin = rows[i].querySelector('.demo-latin');
                // Type the letters one by one
                for (let j = 0; j < tiles.length && alive(); j++) {
                    tiles[j].textContent = DEMO[i].letters[j];
                    tiles[j].classList.add('filled', 'pop');
                    latin.textContent = DEMO[i].latin.slice(0, Math.round(DEMO[i].latin.length * (j + 1) / tiles.length));
                    await wait(380);
                }
                await wait(250);
                // Flip to show the colours
                for (let j = 0; j < tiles.length && alive(); j++) {
                    tiles[j].classList.add('reveal');
                    const status = DEMO[i].statuses[j];
                    setTimeout(() => { tiles[j].classList.add(status); setPartial(tiles[j], DEMO[i], j); }, 150);
                    await wait(260);
                }
                await wait(300);
                const caption = container.querySelector(`.demo-caption[data-step="${i}"]`);
                if (caption) caption.classList.add('visible');
                await wait(i === DEMO.length - 1 ? 2800 : 1800);
            }
        }
    }

    // ---------------------------------------------------------------------

    function init() {
        renderLevelPickers();
        applyLevel();

        // The 📱 and ABC keys on the Telugu keyboard
        document.addEventListener('wordulu:switch-level', event => setLevel(event.detail));

        const helpButton = document.getElementById('help-button');
        if (helpButton) helpButton.addEventListener('click', openHelp);

        const settingsButton = document.getElementById('settings-button');
        if (settingsButton) {
            settingsButton.addEventListener('click', () => openModal(document.getElementById('settings-modal')));
        }

        // Closing the first how-to without choosing keeps the phone's keyboard
        const helpClose = document.querySelector('#help-modal .close-button');
        if (helpClose) {
            helpClose.addEventListener('click', () => {
                if (!hasChosenLevel()) setLevel('phone');
            });
        }

        // First visit: show how to play and ask how they'd like to type
        if (!hasChosenLevel()) {
            setTimeout(openHelp, 300);
        }
    }

    return {
        init,
        getLevel,
        setLevel,
        openHelp
    };
})();
