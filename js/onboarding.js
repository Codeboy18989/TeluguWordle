/**
 * onboarding.js
 * - Typing levels: the phone's own keyboard, Native (Telugu keyboard) or
 *   Learner (English letters)
 * - First visit: starts the hands-on practice puzzle (tour.js)
 * - The short "how to play" (? button) with a looping example of a real
 *   puzzle being solved in two guesses
 * - The settings (⚙️) screen, where the typing level can be changed
 */

const Onboarding = (function() {
    // The phone's own keyboard comes first and is the default; the two
    // on-screen keyboards are there for anyone who wants them
    const LEVELS = {
        phone: {
            icon: '📱',
            short: 'My keyboard',
            title: 'నా ఫోన్ కీబోర్డ్',
            subtitle: "My phone's keyboard · Telugu or English"
        },
        native: {
            icon: 'అ',
            short: 'తెలుగు keys',
            title: 'తెలుగు కీబోర్డ్',
            subtitle: 'Native · Telugu letters'
        },
        learner: {
            icon: 'A',
            short: 'English keys',
            title: 'English letters',
            subtitle: 'Learner · amma → అమ్మ'
        }
    };

    // The example: the word is పడవ (boat). Guess 1 పవనం (breeze) shows all
    // three colours, guess 2 solves it.
    const DEMO = [
        { latin: 'pavanam', letters: ['ప', 'వ', 'నం'], statuses: ['correct', 'present', 'absent'],
          caption: '<b>ప</b> right spot · <b>వ</b> wrong spot · <b>నం</b> not in the word' },
        { latin: 'padava', letters: ['ప', 'డ', 'వ'], statuses: ['correct', 'correct', 'correct'],
          caption: '🎉 పడవ (boat). Solved!' }
    ];

    let demoRun = 0;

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
                    setTimeout(() => tiles[j].classList.add(status), 150);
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

        // "Try a practice word" in the how-to
        const practice = document.getElementById('practice-button');
        if (practice) {
            practice.addEventListener('click', () => {
                closeModal(document.getElementById('help-modal'));
                Tour.start({ practice: true });
            });
        }

        // First visit: learn by playing a tiny puzzle, then today's word.
        // Skipping keeps the phone's own keyboard.
        const played = TeluguWordle.getProgress().guesses > 0 || GameStorage.getStatistics().gamesPlayed > 0;
        if (!hasChosenLevel() && !played) {
            Tour.start({
                level: getLevel(),
                levels: LEVELS,
                onDone: level => {
                    setLevel(level || 'phone');
                    Tour.beginFirstGame();
                }
            });
        }
    }

    return {
        init,
        getLevel,
        setLevel,
        openHelp
    };
})();
