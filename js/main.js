/**
 * main.js
 * Entry point for the Wordulu game application.
 * Initializes the game and sets up event listeners.
 */

document.addEventListener('DOMContentLoaded', async function() {
    // Initialize Firestore words first (if available)
    if (typeof TeluguWordList !== 'undefined' && TeluguWordList.initFirestoreWords) {
        try {
            await TeluguWordList.initFirestoreWords();
        } catch (error) {
            console.warn('Firestore initialization failed, using base dictionary:', error);
        }
    }

    // Fetch today's puzzle (admin-set word + hint from Firestore, or the
    // automatic word of the day) so every player gets the same word
    const todaysPuzzle = await DailyChallenge.load();
    console.log(`📅 Puzzle for ${todaysPuzzle.date} (${todaysPuzzle.source})`);

    TeluguWordList.setPuzzleWords([todaysPuzzle.word, ...todaysPuzzle.alsoAccept]);

    // Read the saved game before today's game replaces it: it may be
    // yesterday's, which the "yesterday's word" card uses
    const previousGame = GameStorage.loadGameState();

    // Initialize the game
    TeluguWordle.init(todaysPuzzle);

    // Learner level: type in English letters (amma -> అమ్మ)
    LearnerInput.init(document.getElementById('keyboard-container'), {
        onSwitchLevel: level => Onboarding.setLevel(level)
    });

    // "My phone's keyboard" level: type with the phone's own keyboard
    PhoneInput.init(document.getElementById('keyboard-container'), {
        onSwitchLevel: level => Onboarding.setLevel(level)
    });

    // Typing levels, the new-player practice, the how-to (? button), settings
    Tour.init();
    Onboarding.init();

    // Privacy-friendly daily counts (see js/analytics.js)
    WorduluStats.visit(Onboarding.getLevel());

    // Returning players: show yesterday's answer once
    Yesterday.show(previousGame).catch(error => console.warn('Yesterday card:', error));

    // Add event listeners for physical keyboard input
    document.addEventListener('keydown', handlePhysicalKeyboard);

    // Setup keyboard toggle button for mobile view
    setupKeyboardToggle();

    // Size the tiles so the whole board fits in the space above the keyboard
    setupBoardSizing();

    /**
     * Fit the game board into the space the layout gives it.
     * Tiles shrink when the keyboard takes more room (or the window is short)
     * and grow back (up to 60px) when the keyboard is hidden.
     */
    function setupBoardSizing() {
        const board = document.getElementById('game-board');
        const root = document.documentElement;
        if (!board) return;

        const MAX_TILE = 60;
        const MIN_TILE = 24;

        function fitBoard() {
            const boardStyle = getComputedStyle(board);
            const wordLength = parseInt(getComputedStyle(root).getPropertyValue('--current-word-length'), 10) || 5;
            const rowCount = board.querySelectorAll('.row').length || 6;
            const gap = parseFloat(boardStyle.rowGap) || 5;

            const availableHeight = board.clientHeight
                - parseFloat(boardStyle.paddingTop) - parseFloat(boardStyle.paddingBottom);
            const availableWidth = board.clientWidth
                - parseFloat(boardStyle.paddingLeft) - parseFloat(boardStyle.paddingRight);

            const byHeight = (availableHeight - gap * (rowCount - 1)) / rowCount;
            const byWidth = (availableWidth - gap * (wordLength - 1)) / wordLength;
            const size = Math.max(MIN_TILE, Math.floor(Math.min(MAX_TILE, byHeight, byWidth)));

            const newValue = size + 'px';
            if (root.style.getPropertyValue('--tile-size') !== newValue) {
                root.style.setProperty('--tile-size', newValue);
            }
        }

        fitBoard();

        if (typeof ResizeObserver !== 'undefined') {
            // Board area changes on window resize and when the keyboard is hidden/shown
            new ResizeObserver(fitBoard).observe(board);
        } else {
            window.addEventListener('resize', fitBoard);
        }

        // Word length changes for each new word (game.js updates --current-word-length)
        new MutationObserver(fitBoard).observe(root, { attributes: true, attributeFilter: ['style'] });
    }

    // Handle physical keyboard input
    function handlePhysicalKeyboard(event) {
        // Ignore if focused on an input element, or a shortcut like Ctrl+R
        if (document.activeElement.tagName === 'INPUT' || event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }
        // Don't type into the game behind an open window (how-to, results...)
        if (document.querySelector('.modal.show')) {
            return;
        }
        
        const key = event.key;

        // Phone-keyboard level: send typing to its text box
        if (Onboarding.getLevel() === 'phone') {
            if (key.length === 1 || key === 'Enter' || key === 'Backspace') PhoneInput.focus();
            return;
        }

        // Learner level: English letters become Telugu
        if (Onboarding.getLevel() === 'learner') {
            if (key === 'Enter' || key === 'Backspace' || /^[a-zA-Z]$/.test(key)) {
                LearnerInput.handleKey(key === 'Enter' ? 'enter' : key === 'Backspace' ? 'backspace' : key);
                event.preventDefault();
            }
            return;
        }
        
        // Handle Enter key
        if (key === 'Enter') {
            TeluguWordle.handleKeyInput('enter');
            event.preventDefault();
        }
        // Handle Backspace key
        else if (key === 'Backspace') {
            TeluguWordle.handleKeyInput('backspace');
            event.preventDefault();
        }
        // Handle common transliteration for Telugu typing
        // This is a simple mapping and can be extended
        else if (/^[a-zA-Z0-9]$/.test(key)) {
            // For MVP, we'll just ignore physical keyboard Latin characters
            // In a future version, we could implement transliteration or mapping
            // event.preventDefault();
        }
    }
    
    // Set up keyboard toggle functionality
    function setupKeyboardToggle() {
        // Wait for keyboard to be initialized
        setTimeout(() => {
            const keyboardContainer = document.getElementById('keyboard-container');
            const keyboardSections = document.querySelectorAll('.keyboard-section');
            const toggleButton = document.getElementById('toggle-keyboard');

            if (!keyboardSections.length || !toggleButton || !keyboardContainer) {
                console.warn('Keyboard elements not found');
                return;
            }

            // Initialize keyboard state - visible by default
            let keyboardVisible = true;

            // Toggle keyboard visibility when button is clicked
            toggleButton.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                keyboardVisible = !keyboardVisible;

                if (keyboardVisible) {
                    // Show the active section
                    keyboardSections.forEach(section => {
                        if (section.classList.contains('active')) {
                            section.style.display = 'block';
                        }
                    });
                    keyboardContainer.classList.remove('keyboard-minimized');
                    toggleButton.classList.remove('hidden-state');
                    toggleButton.innerHTML = '▼ Hide';
                    toggleButton.setAttribute('aria-label', 'Hide Keyboard');
                } else {
                    // Hide all sections but keep tabs visible
                    keyboardSections.forEach(section => {
                        section.style.display = 'none';
                    });
                    keyboardContainer.classList.add('keyboard-minimized');
                    toggleButton.classList.add('hidden-state');
                    toggleButton.innerHTML = '▲ Show';
                    toggleButton.setAttribute('aria-label', 'Show Keyboard');
                }
            });

            console.log('✅ Keyboard toggle initialized');
        }, 500);
    }

    
    // Handle dark mode toggle if implemented in settings
    const darkModeToggle = document.getElementById('dark-mode-toggle');
    if (darkModeToggle) {
        const settings = GameStorage.getSettings();
        
        // Set initial state
        if (settings.darkTheme) {
            document.body.classList.add('dark-theme');
        }
        
        darkModeToggle.addEventListener('click', function() {
            // Toggle dark mode class on body
            document.body.classList.toggle('dark-theme');
            
            // Update settings
            const newSettings = GameStorage.getSettings();
            newSettings.darkTheme = document.body.classList.contains('dark-theme');
            GameStorage.saveSettings(newSettings);
        });
    }
    
    // Register service worker for offline capabilities if supported
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', function() {
            // Use relative path for flexible deployment (works in subdirectories)
            navigator.serviceWorker.register('./service-worker.js').then(function(registration) {
                console.log('ServiceWorker registration successful with scope: ', registration.scope);
            }, function(err) {
                console.log('ServiceWorker registration failed: ', err);
            });
        });
    }
    
});