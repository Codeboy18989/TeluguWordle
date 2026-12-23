/**
 * game.js
 * Core game logic for the Wordulu game.
 */

const TeluguWordle = (function() {
    // Game configuration
    const CONFIG = {
        // Number of attempts allowed
        MAX_ATTEMPTS: 6,
        // Min and max word length (in Telugu units, not characters)
        MIN_WORD_LENGTH: 2,  // Changed from 3 to support 2-unit words like తల, కాలు
        MAX_WORD_LENGTH: 5,
        // Animation timing
        FLIP_ANIMATION_DURATION: 500, // ms
        DANCE_ANIMATION_DURATION: 300, // ms,
        // Delay between revealing tiles
        REVEAL_DELAY: 200 // ms
    };
    
    // Game state
    let state = {
        targetWord: '',          // Current target word
        targetWordParts: [],     // Target word split into parts
        guesses: [],             // Array of guesses
        currentGuess: '',        // Current guess being typed
        gameStatus: 'playing',   // 'playing', 'won', 'lost'
        revealingRow: false,     // Flag to track revealing animation
        currentRow: 0,           // Current row (attempt)
        gameBoard: null,         // Reference to game board element
        initialized: false,      // Flag to track initialization
        date: '',                // Puzzle date (YYYY-MM-DD, player's local day)
        hint: '',                // Today's admin hint (may be empty)
        hintsRevealed: []        // Ids of the hint-ladder clues the player opened
    };

    // Hint ladder: each clue gives a little more and unlocks only after
    // enough guesses, so players get help when they are stuck, not before.
    const HINT_LADDER = [
        { id: 'hint', after: 0, label: 'సూచన (Clue)' },
        { id: 'first', after: 3, label: 'మొదటి అక్షరం (First letter)' },
        { id: 'letters', after: 5, label: 'అక్షరాలు, గుర్తులు లేకుండా (Letters without vowel signs)' }
    ];

    // Today's puzzle, provided by DailyChallenge.load() via init()
    let daily = null;
    let countdownTimer = null;
    
    /**
     * Initialize the game
     * @param {{date: string, word: string, hint: string}} todaysPuzzle - from DailyChallenge.load()
     */
    function init(todaysPuzzle) {
        if (state.initialized) return;

        daily = todaysPuzzle;
        
        // Get DOM references
        state.gameBoard = document.getElementById('game-board');
        
        // Create the game board grid
        createGameBoard();
        
        // Initialize keyboard
        TeluguKeyboard.init(
            document.getElementById('keyboard-container'),
            handleKeyInput
        );
        
        // Resume today's game if there is one; otherwise start today's puzzle.
        // A saved game from an earlier day is discarded, so a new day always
        // brings a new word.
        const savedState = GameStorage.loadGameState();
        if (shouldResume(savedState)) {
            restoreGameState(savedState);
        } else {
            startNewGame();
        }
        
        // Set initialized flag
        state.initialized = true;
        
        // Set up event listeners for modals and the hint button
        setupModalListeners();
        setupHint();

        // Already finished today's puzzle? Show the result and countdown
        if (state.gameStatus !== 'playing') {
            setTimeout(showGameResult, 400);
        }
    }

    /**
     * Is this guess one of today's extra accepted answers?
     * Only applies to today's puzzle word (not a game kept from before a
     * mid-day word change).
     */
    function isAlsoAccepted(guess) {
        if (!daily || !daily.alsoAccept || !daily.alsoAccept.length) return false;
        if (state.targetWord !== daily.word) return false;
        return daily.alsoAccept.includes(TeluguUtils.normalizeTeluguText(guess));
    }

    /**
     * Should a saved game be resumed instead of starting today's puzzle?
     * Yes if it is from today. If the admin changed today's word after the
     * player loaded it, an untouched game switches to the new word, but a game
     * already in progress is kept so nobody loses their guesses.
     */
    function shouldResume(savedState) {
        if (!savedState || !savedState.targetWord) return false;
        if (savedState.date !== daily.date) return false;
        const sameWord = savedState.targetWord === daily.word;
        const hasProgress = savedState.guesses && savedState.guesses.length > 0;
        return sameWord || hasProgress;
    }
    
    /**
     * Create the game board DOM elements
     * Note: Tiles are created dynamically in adjustTileVisibility()
     */
    function createGameBoard() {
        // Clear existing board
        state.gameBoard.innerHTML = '';
        // Board will be populated when adjustTileVisibility() is called
    }
    
    /**
     * Start today's puzzle
     */
    function startNewGame() {
        // Clear the board
        clearBoard();

        // Today's word (same for every player)
        state.date = daily.date;
        state.hint = daily.hint;
        state.hintsRevealed = [];
        state.targetWord = daily.word;
        state.targetWordParts = TeluguUtils.splitTeluguWord(state.targetWord);

        // DIAGNOSTIC LOGGING
        console.log('=== NEW GAME STARTED ===');
        console.log('New game word:', state.targetWord);
        console.log('Word parts:', state.targetWordParts);
        console.log('Word length (units):', state.targetWordParts.length);
        console.log('About to create grid with', state.targetWordParts.length, 'columns');

        // Reset game state
        state.guesses = [];
        state.currentGuess = '';
        state.gameStatus = 'playing';
        state.currentRow = 0;

        // Reset keyboard
        TeluguKeyboard.resetKeyStatuses();

        // THIS IS THE KEY PART - Update UI based on the word length
        adjustTileVisibility(state.targetWordParts.length);

        // Save initial state
        saveGameState();

        // Update the current row to highlight active tiles
        updateCurrentRow();

        console.log('=== NEW GAME SETUP COMPLETE ===');
    }
    
    /**
     * Rebuild the game board with the exact number of tiles needed
     * This completely avoids hidden tile issues
     * @param {number} wordLength - The length of the current target word
     */
    function adjustTileVisibility(wordLength) {
        console.log('Rebuilding board for word length:', wordLength);

        // Ensure wordLength is within our supported range
        wordLength = Math.max(CONFIG.MIN_WORD_LENGTH, Math.min(wordLength, CONFIG.MAX_WORD_LENGTH));

        // Clear and rebuild the entire board
        state.gameBoard.innerHTML = '';

        // Create rows with exactly wordLength tiles each
        for (let i = 0; i < CONFIG.MAX_ATTEMPTS; i++) {
            const row = document.createElement('div');
            row.className = 'row';
            row.dataset.row = i;

            // Create exactly wordLength tiles (no more, no less)
            for (let j = 0; j < wordLength; j++) {
                const tile = document.createElement('div');
                tile.className = 'tile';
                tile.dataset.col = j;
                row.appendChild(tile);
            }

            state.gameBoard.appendChild(row);
        }

        // Update CSS variable for consistent styling
        document.documentElement.style.setProperty('--current-word-length', wordLength);

        console.log('Board rebuilt: 6 rows x', wordLength, 'columns');
    }
    
    /**
     * Restore a saved game state
     * @param {Object} savedState - The saved game state
     */
    function restoreGameState(savedState) {
        // Update state
        state.targetWord = savedState.targetWord;
        state.targetWordParts = savedState.targetWordParts || TeluguUtils.splitTeluguWord(state.targetWord);
        state.guesses = savedState.guesses;
        state.currentGuess = savedState.currentGuess || '';
        state.gameStatus = savedState.gameStatus;
        state.currentRow = savedState.currentRow;
        state.date = savedState.date;
        state.hintsRevealed = Array.isArray(savedState.hintsRevealed)
            ? savedState.hintsRevealed
            : (savedState.hintRevealed ? ['hint'] : []); // older saves had one hint
        // Hint always comes from today's puzzle, so admin edits show up
        state.hint = daily.hint;
        
        console.log('Restoring game state with word:', state.targetWord);
        console.log('Word parts:', state.targetWordParts);
        
        // THIS IS THE KEY PART - Adjust tiles for the restored word
        adjustTileVisibility(state.targetWordParts.length);
        
        // Update UI
        clearBoard();
        
        // Render previous guesses
        for (let i = 0; i < state.guesses.length; i++) {
            const guessString = state.guesses[i];
            const guessParts = TeluguUtils.splitTeluguWord(guessString);
            
            // Fill in the guessed rows
            const row = state.gameBoard.querySelector(`.row[data-row="${i}"]`);
            
            // Fill in the tiles
            const tiles = row.querySelectorAll('.tile');
            for (let j = 0; j < guessParts.length; j++) {
                if (j < tiles.length) {
                    tiles[j].textContent = guessParts[j];
                    tiles[j].classList.add('filled');
                }
            }
            
            // Apply evaluation results
            const evaluation = evaluateGuess(guessString);
            for (let j = 0; j < evaluation.length; j++) {
                if (j < tiles.length) {
                    applyResult(tiles[j], evaluation[j]);
                    
                    // Update keyboard status
                    TeluguKeyboard.updateKeyStatus(guessParts[j], evaluation[j].status);
                }
            }
        }
        
        // Render current guess if any
        if (state.currentGuess && state.gameStatus === 'playing') {
            const currentGuessParts = TeluguUtils.splitTeluguWord(state.currentGuess);
            const currentRow = state.gameBoard.querySelector(`.row[data-row="${state.currentRow}"]`);
            const tiles = currentRow.querySelectorAll('.tile');
            
            for (let j = 0; j < currentGuessParts.length; j++) {
                if (j < tiles.length) {
                    tiles[j].textContent = currentGuessParts[j];
                    tiles[j].classList.add('filled');
                }
            }
        }
        
        // Check if game is over and show appropriate screens
        if (state.gameStatus !== 'playing') {
            setTimeout(() => {
                showGameResult();
            }, 500);
        }
    }
    
    /**
     * Clear the game board UI
     */
    function clearBoard() {
        // Reset all tiles
        const tiles = state.gameBoard.querySelectorAll('.tile');
        tiles.forEach(tile => {
            tile.textContent = '';
            tile.className = 'tile';
            delete tile.dataset.base;
        });
    }

    /**
     * Colour a tile. A "partial" yellow (same main letter, different vowel sign,
     * conjunct or ం) also gets a green corner badge with that letter.
     */
    function applyResult(tile, result) {
        tile.classList.add(result.status);
        if (result.partial) {
            tile.classList.add('partial');
            tile.dataset.base = result.partial;
        }
    }

    // The first time a player sees the corner badge, say what it means
    const PARTIAL_TIP_KEY = 'wordulu_partial_tip_seen';
    function maybeExplainPartial(evaluation) {
        const partial = evaluation.find(r => r.partial);
        if (!partial) return false;
        try {
            if (localStorage.getItem(PARTIAL_TIP_KEY)) return false;
            localStorage.setItem(PARTIAL_TIP_KEY, '1');
        } catch (e) { return false; }
        const base = partial.partial;
        // A standalone vowel (ఏ) has no vowel sign or conjunct to change, only ం
        const [te, en] = TeluguUtils.isVowel(base)
            ? [`అచ్చు ${base} సరైనదే, సున్నా చేర్చండి లేదా తీసేయండి (${base} / ${base}ం)`, `the vowel ${base} is right, but its ending isn't (${base} / ${base}ం)`]
            : [`హల్లు ${base} సరైనదే, గుణింతం లేదా వత్తు మార్చండి`, `the consonant ${base} is right, change its vowel sign or conjunct`];
        showNotification(`పసుపు + ఆకుపచ్చ మూల ${base}: ${te}\nYellow with a green ${base} corner: ${en}`, 6000,
            { below: state.gameBoard.querySelector(`.row[data-row="${state.currentRow - 1}"]`) });
        return true;
    }
    
    /**
     * Handle keyboard input
     * @param {string} input - The keyboard input (character or action)
     */
    function handleKeyInput(input) {
        // Ignore input if game is not in playing state or if animation is in progress
        if (state.gameStatus !== 'playing' || state.revealingRow) {
            return;
        }
        
        // Handle special actions
        if (input === 'enter') {
            submitGuess();
        } else if (input === 'backspace') {
            deleteLetter();
        } else {
            // Handle character input
            addLetter(input);
        }
    }
    
    /**
     * Add a letter to the current guess
     * @param {string} letter - The letter to add
     */
    function addLetter(letter) {
        const isVowelDiacritic = TeluguUtils.isVowelDiacritic(letter);

        console.log('=== ADD LETTER DEBUG ===');
        console.log('Letter to add:', letter, 'Is diacritic:', isVowelDiacritic);
        console.log('Current guess:', state.currentGuess);
        console.log('Current guess length (chars):', state.currentGuess.length);

        // For vowel diacritics, we need at least one character to attach to
        if (isVowelDiacritic && state.currentGuess.length === 0) {
            console.log('BLOCKED: Diacritic with no base character');
            return;
        }

        // Get current parts
        const currentParts = TeluguUtils.splitTeluguWord(state.currentGuess);
        console.log('Current parts:', currentParts, 'Count:', currentParts.length);

        // Try adding the letter temporarily to see what the result would be
        const testGuess = state.currentGuess + letter;
        const testParts = TeluguUtils.splitTeluguWord(testGuess);

        console.log('Test guess:', testGuess);
        console.log('Test parts:', testParts, 'Count:', testParts.length);
        console.log('Target parts:', state.targetWordParts, 'Count:', state.targetWordParts.length);
        console.log('Would exceed?', testParts.length, '>', state.targetWordParts.length, '=', testParts.length > state.targetWordParts.length);

        // For vowel diacritics, always allow (they combine with existing chars)
        // For other characters, only allow if we won't exceed max length
        if (!isVowelDiacritic && testParts.length > state.targetWordParts.length) {
            console.log('BLOCKED: Would exceed max length');
            return;
        }

        console.log('ALLOWED: Adding letter to guess');

        // Add the letter to current guess
        state.currentGuess += letter;

        // Update the UI
        updateCurrentRow();

        // Save game state
        saveGameState();

        console.log('=== END ADD LETTER ===');
    }
    
    /**
     * Replace the whole current guess (used by the Learner level, which
     * converts English letters to Telugu as the player types).
     * @param {string} text - Telugu text for the current row
     * @param {string} [shown] - what the tiles show while a letter is half
     *   typed (అమ్మ్ for "amm"); the guess itself is always `text`
     * @returns {boolean} false if it doesn't fit (too long) or input is paused
     */
    function setGuessText(text, shown) {
        if (state.gameStatus !== 'playing' || state.revealingRow) return false;
        text = text || '';
        if (TeluguUtils.splitTeluguWord(text).length > state.targetWordParts.length) return false;
        state.currentGuess = text;
        updateCurrentRow(shown || text);
        saveGameState();
        return true;
    }

    /**
     * Delete the last letter from the current guess
     */
    function deleteLetter() {
        if (state.currentGuess.length === 0) {
            return;
        }
        
        // Get current guess parts
        const currentGuessParts = TeluguUtils.splitTeluguWord(state.currentGuess);
        
        // Remove the last part
        if (currentGuessParts.length > 0) {
            // Reconstruct the guess without the last part
            const newParts = currentGuessParts.slice(0, -1);
            state.currentGuess = newParts.join('');
        }
        
        // Update the UI
        updateCurrentRow();
        
        // Save game state
        saveGameState();
    }
    
    /**
     * Update the display of the current guess row
     */
    function updateCurrentRow(shown = state.currentGuess) {
        const currentGuessParts = TeluguUtils.splitTeluguWord(shown);
        const currentRow = state.gameBoard.querySelector(`.row[data-row="${state.currentRow}"]`);
        const tiles = currentRow.querySelectorAll('.tile');
        
        // Reset all tiles in the current row
        tiles.forEach(tile => {
            tile.textContent = '';
            tile.classList.remove('filled');
        });
        
        // Fill in the current guess
        for (let i = 0; i < currentGuessParts.length; i++) {
            if (i < tiles.length) {
                tiles[i].textContent = currentGuessParts[i];
                tiles[i].classList.add('filled');
            }
        }
    }
    
    /**
     * Submit the current guess
     * Option C Rules: Must fill all boxes, word must be valid
     */
    function submitGuess() {
        const currentGuessParts = TeluguUtils.splitTeluguWord(state.currentGuess);
        const targetWordLength = state.targetWordParts.length;

        console.log('Submitting guess:', state.currentGuess);
        console.log('Guess parts:', currentGuessParts);
        console.log('Target length:', targetWordLength);

        // Check if we have a complete word matching the target length
        if (currentGuessParts.length !== targetWordLength) {
            showNotification(`${targetWordLength} అక్షరాల పదం ఉండాలి (Word must be ${targetWordLength} units)`);
            shakeCurrentRow();
            return;
        }

        // Check if it's a valid Telugu word (but don't block submission)
        // This allows learners to see color feedback even for invalid words
        const isValidWord = TeluguWordList.isValidWord(state.currentGuess) || isAlsoAccepted(state.currentGuess);
        if (!isValidWord) {
            console.log('Word not in dictionary:', state.currentGuess, '- but showing feedback anyway');
            // Show a brief notification, but continue with evaluation
            showNotification('నిఘంటువులో లేదు, కానీ రంగులు చూడండి (Not in dictionary, but check the colors)');
        }

        // The tiles may still show a half-typed letter (అమ్మ్)
        updateCurrentRow();

        // Add to guesses
        state.guesses.push(state.currentGuess);

        // Evaluate the guess (always show color feedback)
        const evaluation = evaluateGuess(state.currentGuess);

        // Start the reveal animation
        state.revealingRow = true;
        revealRowAnimation(evaluation);

        // Log success
        console.log('Guess submitted successfully:', state.currentGuess);
    }
    
    /**
     * Evaluate a guess against the target word
     * Option C Rules: Simplified Telugu-aware evaluation
     * @param {string} guess - The guess to evaluate
     * @returns {Array} Array of evaluation results
     */
    function evaluateGuess(guess) {
        const guessParts = TeluguUtils.splitTeluguWord(guess);
        const results = [];

        // An extra answer the admin accepts for today (e.g. a synonym) wins outright
        if (isAlsoAccepted(guess)) {
            return guessParts.map(letter => ({ letter, status: 'correct' }));
        }

        // Make copies to avoid modifying originals
        const targetCopy = [...state.targetWordParts];
        const guessCopy = [...guessParts];

        // Create a map to track which target parts have been matched
        const matched = new Array(targetCopy.length).fill(false);

        // First pass: Identify correct positions (green) - exact matches
        for (let i = 0; i < guessCopy.length; i++) {
            if (i < targetCopy.length) {
                if (TeluguUtils.normalizeTeluguText(guessCopy[i]) === TeluguUtils.normalizeTeluguText(targetCopy[i])) {
                    results[i] = { letter: guessCopy[i], status: 'correct' };
                    matched[i] = true;
                } else {
                    // Placeholder for now
                    results[i] = { letter: guessCopy[i], status: 'absent' };
                }
            } else {
                // Handle case where guess is longer than target
                results[i] = { letter: guessCopy[i], status: 'absent' };
            }
        }

        // Second pass: Check for Telugu-specific hints in same position
        // (same main letter but different signs on it - ONLY in same position)
        for (let i = 0; i < guessCopy.length; i++) {
            if (results[i].status === 'correct') {
                continue; // Skip exact matches
            }

            if (i < targetCopy.length) {
                // Same main letter, different signs (కి / కా, ఏం / ఏ) at THIS position
                if (TeluguUtils.hasSameBaseLetter(guessCopy[i], targetCopy[i])) {
                    results[i].status = 'present';
                    // Shown as a green corner badge: this letter is right,
                    // the vowel sign, conjunct or ం isn't
                    results[i].partial = TeluguUtils.getBaseConsonant(targetCopy[i]);
                    console.log(`Telugu hint at position ${i}: ${guessCopy[i]} vs ${targetCopy[i]} (same main letter)`);
                }
            }
        }

        // Third pass: Standard Wordle logic - exact character exists elsewhere
        for (let i = 0; i < guessCopy.length; i++) {
            if (results[i].status === 'correct' || results[i].status === 'present') {
                continue; // Skip already matched positions
            }

            // Check if this exact character exists elsewhere in the target
            for (let j = 0; j < targetCopy.length; j++) {
                // Skip positions that are already perfectly matched
                if (matched[j]) continue;

                // Compare normalized characters - must be EXACT match
                if (TeluguUtils.normalizeTeluguText(guessCopy[i]) === TeluguUtils.normalizeTeluguText(targetCopy[j])) {
                    results[i].status = 'present';
                    matched[j] = true; // Mark this target position as matched
                    console.log(`Standard Wordle match: ${guessCopy[i]} exists at different position`);
                    break;
                }
            }

            // If no match found, it remains 'absent'
        }

        console.log('Evaluation:', guess, results.map(r => r.status).join(', '));
        return results;
    }
    
    /**
     * Animate revealing the evaluation of a row
     * @param {Array} evaluation - The evaluation results
     */
    function revealRowAnimation(evaluation) {
        const currentRow = state.gameBoard.querySelector(`.row[data-row="${state.currentRow}"]`);
        const tiles = currentRow.querySelectorAll('.tile:not(.hidden-tile)');
        
        console.log('Revealing row animation for row:', state.currentRow);
        
        // Reveal tiles one by one with delay
        for (let i = 0; i < tiles.length; i++) {
            if (i < evaluation.length) {
                // Use setTimeout to stagger the animation
                setTimeout(() => {
                    // Apply flip animation
                    tiles[i].classList.add('reveal');
                    
                    // After half the animation (when tile is flipped halfway), apply the status class
                    setTimeout(() => {
                        // Apply status class (correct, present, absent)
                        applyResult(tiles[i], evaluation[i]);
                        
                        // Update keyboard status
                        TeluguKeyboard.updateKeyStatus(evaluation[i].letter, evaluation[i].status);
                        
                        // If last tile, finalize the guess after animation completes
                        if (i === Math.min(tiles.length, evaluation.length) - 1) {
                            setTimeout(() => {
                                finalizeGuess(evaluation);
                            }, CONFIG.FLIP_ANIMATION_DURATION / 2);
                        }
                    }, CONFIG.FLIP_ANIMATION_DURATION / 2);
                }, i * CONFIG.REVEAL_DELAY);
            }
        }
    }
    
    /**
     * Finalize the guess after animation completes
     * @param {Array} evaluation - The evaluation results
     */
    function finalizeGuess(evaluation) {
        console.log('Finalizing guess, current row:', state.currentRow);
        
        // Check for win - all letters must be 'correct'
        const isWin = evaluation.every(result => result.status === 'correct');
        
        if (isWin) {
            state.gameStatus = 'won';
            GameStorage.updateStatistics(true, state.currentRow + 1, state.date);
            if (typeof WorduluStats !== 'undefined') WorduluStats.count(['played', 'won']);
            showNotification('అభినందనలు! (Congratulations!)');
            animateWin();
            console.log('Game won at row:', state.currentRow + 1);
        } else {
            // Move to next row or end game
            state.currentRow++;
            console.log('Moving to next row:', state.currentRow);
            
            if (state.currentRow >= CONFIG.MAX_ATTEMPTS) {
                state.gameStatus = 'lost';
                GameStorage.updateStatistics(false, null, state.date);
                if (typeof WorduluStats !== 'undefined') WorduluStats.count(['played', 'lost']);
                console.log('Game lost, max attempts reached');
            }
        }
        
        if (state.gameStatus === 'playing' && typeof WorduluStats !== 'undefined') WorduluStats.count(['played']);

        // Reset current guess
        state.currentGuess = '';
        
        // Animation complete
        state.revealingRow = false;
        
        // Save game state
        saveGameState();
        document.dispatchEvent(new CustomEvent('wordulu:guess-done'));

        // A new clue on the hint ladder just unlocked
        renderHint();
        const next = nextHint();
        const explained = state.gameStatus === 'playing' && maybeExplainPartial(evaluation);
        if (state.gameStatus === 'playing' && next && next.after === state.guesses.length && next.after > 0) {
            // After the badge explanation, if that is showing
            setTimeout(() => showNotification('💡 కొత్త సూచన సిద్ధం (A new clue is ready)'), explained ? 6400 : 300);
        }
        
        // Show game result if game is over
        if (state.gameStatus !== 'playing') {
            setTimeout(() => {
                showGameResult();
            }, 1500);
        } else {
            // Ensure the next row is ready for input
            updateCurrentRow();
        }
    }
    
    /**
     * Save the current game state to local storage
     */
    function saveGameState() {
        const gameState = {
            targetWord: state.targetWord,
            targetWordParts: state.targetWordParts,
            guesses: state.guesses,
            currentGuess: state.currentGuess,
            gameStatus: state.gameStatus,
            currentRow: state.currentRow,
            wordLength: state.targetWordParts.length, // Save word length for proper UI restoration
            date: state.date,
            hintsRevealed: state.hintsRevealed
        };
        
        GameStorage.saveGameState(gameState);
    }
    
    /**
     * Show a notification to the player
     * @param {string} message - The message to display
     */
    let notificationTimer = null;
    function showNotification(message, duration = 2000, { below = null } = {}) {
        const notification = document.getElementById('notification');
        clearTimeout(notificationTimer);
        // Optionally sit just under an element (e.g. the row it talks about)
        notification.style.top = below ? `${Math.round(below.getBoundingClientRect().bottom + 8)}px` : '';
        notification.textContent = message;
        notification.classList.remove('hidden');
        notification.classList.add('show');
        
        // Hide after delay (a newer message restarts the timer)
        notificationTimer = setTimeout(() => {
            notification.classList.remove('show');
            notificationTimer = setTimeout(() => {
                notification.classList.add('hidden');
            }, 300);
        }, duration);
    }
    
    /**
     * Shake the current row (for invalid input)
     */
    function shakeCurrentRow() {
        const currentRow = state.gameBoard.querySelector(`.row[data-row="${state.currentRow}"]`);
        currentRow.classList.add('shake');
        
        // Remove class after animation completes
        setTimeout(() => {
            currentRow.classList.remove('shake');
        }, 500);
    }
    
    /**
     * Animate the win celebration
     */
    function animateWin() {
        const currentRow = state.gameBoard.querySelector(`.row[data-row="${state.currentRow}"]`);
        const tiles = currentRow.querySelectorAll('.tile:not(.hidden-tile)');
        
        // Add dance animation to each tile with delay
        for (let i = 0; i < tiles.length; i++) {
            // Set animation order as a CSS variable for proper sequencing
            tiles[i].style.setProperty('--animation-order', i);
            
            // Add dance class with slight delay to ensure proper sequencing
            setTimeout(() => {
                tiles[i].classList.add('dance');
            }, i * 100);
        }
        
        // Remove animation classes after they complete
        setTimeout(() => {
            tiles.forEach(tile => {
                tile.classList.remove('dance');
            });
        }, 1500);
    }
    
    /**
     * Show the game result modal
     */
    function showGameResult() {
        const modal = document.getElementById('game-result-modal');
        const titleElement = document.getElementById('result-title');
        const messageElement = document.getElementById('result-message');
        const correctWordElement = document.getElementById('correct-word');
        const statsElement = document.getElementById('result-stats');
        
        // Set content based on game result
        if (state.gameStatus === 'won') {
            titleElement.textContent = 'విజయం! (Victory!)';
            messageElement.textContent = `మీరు ${state.currentRow + 1} ప్రయత్నాలలో గెలిచారు.`;
        } else {
            titleElement.textContent = 'అయ్యో! (Oops!)';
            messageElement.textContent = 'మీరు పదాన్ని ఊహించలేకపోయారు.';
        }
        const cluesUsed = state.hintsRevealed.length;
        if (cluesUsed) {
            messageElement.textContent += ` 💡 ${cluesUsed} సూచన${cluesUsed > 1 ? 'లు' : ''} (${cluesUsed} clue${cluesUsed > 1 ? 's' : ''} used)`;
        }
        
        // Show correct word (and credit an accepted alternative answer)
        const winningGuess = state.gameStatus === 'won' ? state.guesses[state.guesses.length - 1] : null;
        if (winningGuess && isAlsoAccepted(winningGuess)) {
            correctWordElement.textContent =
                `మీ జవాబు "${winningGuess}" కూడా సరైనదే! ఈరోజు పదం: ${state.targetWord} ` +
                `(Your answer is also correct! Today's word: ${state.targetWord})`;
        } else {
            correctWordElement.textContent = `సరైన పదం: ${state.targetWord}`;
        }
        
        // Show statistics
        const stats = GameStorage.getStatistics();
        statsElement.innerHTML = `
            <div class="stat-box">
                <div class="stat-value">${stats.gamesPlayed}</div>
                <div class="stat-label">ఆటలు (Games)</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">${Math.round((stats.gamesWon / Math.max(1, stats.gamesPlayed)) * 100)}%</div>
                <div class="stat-label">విజయాలు (Wins)</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">${stats.currentStreak}</div>
                <div class="stat-label">ప్రస్తుత విజయాల వరుస (Current Streak)</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">${stats.maxStreak}</div>
                <div class="stat-label">గరిష్ట విజయాల వరుస (Max Streak)</div>
            </div>
        `;
        
        // Share buttons, filter coffee, WhatsApp channel
        if (typeof Community !== 'undefined') Community.renderResult();

        // Countdown to tomorrow's word (replaces "Play Again": one puzzle per day)
        startNextWordCountdown();

        // Show modal
        modal.classList.remove('hidden');
        modal.classList.add('show');
    }

    /**
     * Show a live HH:MM:SS countdown to the next local midnight.
     * When it reaches zero the page reloads to fetch the new day's word.
     */
    function startNextWordCountdown() {
        const countdownElement = document.getElementById('next-word-countdown');
        if (!countdownElement) return;

        function format(ms) {
            const total = Math.max(0, Math.floor(ms / 1000));
            const h = String(Math.floor(total / 3600)).padStart(2, '0');
            const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
            const sec = String(total % 60).padStart(2, '0');
            return `${h}:${m}:${sec}`;
        }

        function tick() {
            const remaining = DailyChallenge.msUntilNextDay();
            countdownElement.textContent = format(remaining);
            // A new day has started (or the device clock moved past the puzzle date)
            if (remaining <= 1000 || DailyChallenge.getDateKey() !== state.date) {
                clearInterval(countdownTimer);
                setTimeout(() => window.location.reload(), 1000);
            }
        }

        clearInterval(countdownTimer);
        tick();
        countdownTimer = setInterval(tick, 1000);
    }

    // ------------------------------------------------------------------------
    // HINT LADDER (💡)
    // 1. The admin's clue for the day (if any), available from the start
    // 2. The first letter, after 3 guesses
    // 3. All the letters without vowel signs, after 5 guesses
    // Clues stay hidden until the player asks, and opened clues stay on
    // screen under the title so they don't have to remember them.
    // ------------------------------------------------------------------------

    function hintText(id) {
        if (id === 'hint') return state.hint;
        if (id === 'first') return state.targetWordParts[0] || '';
        if (id === 'letters') {
            return state.targetWordParts.map(part => TeluguUtils.getBaseConsonant(part)).join(' · ');
        }
        return '';
    }

    /** The clues available today (no admin clue means the ladder starts at 2) */
    function hintLadder() {
        return HINT_LADDER.filter(rung => rung.id !== 'hint' || !!state.hint);
    }

    function isUnlocked(rung) {
        return state.gameStatus !== 'playing' || state.guesses.length >= rung.after;
    }

    function nextHint() {
        return hintLadder().find(rung => !state.hintsRevealed.includes(rung.id)) || null;
    }

    function revealNextHint() {
        const next = nextHint();
        if (!next || !isUnlocked(next)) return;
        state.hintsRevealed = [...state.hintsRevealed, next.id];
        saveGameState();
        renderHint();
    }

    function setupHint() {
        const hintButton = document.getElementById('hint-button');
        const panel = document.getElementById('hint-panel');
        if (!hintButton || !panel) return;

        hintButton.addEventListener('click', event => {
            event.stopPropagation();
            panel.classList.toggle('hidden');
            renderHint();
        });
        panel.addEventListener('click', event => {
            event.stopPropagation();
            if (event.target.closest('[data-reveal-hint]')) revealNextHint();
            if (event.target.closest('[data-close-hint]')) panel.classList.add('hidden');
        });
        document.addEventListener('click', () => panel.classList.add('hidden'));
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') panel.classList.add('hidden');
        });

        renderHint();
    }

    function renderHint() {
        const hintButton = document.getElementById('hint-button');
        const hintTextEl = document.getElementById('hint-text');
        const panel = document.getElementById('hint-panel');
        if (!hintButton || !hintTextEl || !panel) return;

        const ladder = hintLadder();
        const next = nextHint();
        const ready = !!next && isUnlocked(next) && state.gameStatus === 'playing';
        hintButton.classList.toggle('has-hint', ready);
        hintButton.classList.remove('no-hint');
        hintButton.setAttribute('aria-label', ready ? 'Hint: a clue is ready' : 'Hints');
        hintButton.title = ready ? 'సూచన సిద్ధం (A clue is ready)' : 'సూచనలు (Clues)';

        // Opened clues stay visible under the title
        const opened = ladder.filter(rung => state.hintsRevealed.includes(rung.id));
        if (opened.length) {
            hintTextEl.textContent = opened.map(rung => hintText(rung.id)).join(' · ');
            hintTextEl.style.display = 'block';
        } else {
            hintTextEl.textContent = '';
            hintTextEl.style.display = 'none';
        }

        // The ladder itself
        const list = document.createElement('ol');
        list.className = 'hint-ladder';
        ladder.forEach(rung => {
            const item = document.createElement('li');
            const label = document.createElement('div');
            label.className = 'hint-rung-label';
            label.textContent = rung.label;
            item.appendChild(label);

            const body = document.createElement('div');
            body.className = 'hint-rung-body';
            if (state.hintsRevealed.includes(rung.id)) {
                item.className = 'opened';
                body.textContent = hintText(rung.id);
            } else if (rung === next && isUnlocked(rung)) {
                item.className = 'ready';
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.revealHint = '';
                button.textContent = 'చూపించు (Show)';
                body.appendChild(button);
            } else {
                item.className = 'locked';
                const left = rung.after - state.guesses.length;
                body.textContent = isUnlocked(rung)
                    ? '🔒 ముందు పై సూచన చూడండి (Open the clue above first)'
                    : `🔒 ఇంకా ${left} ప్రయత్నాల తర్వాత (after ${left} more guess${left > 1 ? 'es' : ''})`;
            }
            item.appendChild(body);
            list.appendChild(item);
        });

        panel.innerHTML = `
            <div class="hint-panel-header">
                <strong>💡 సూచనలు (Clues)</strong>
                <button type="button" class="hint-panel-close" data-close-hint aria-label="Close">&times;</button>
            </div>`;
        panel.appendChild(list);
        const note = document.createElement('p');
        note.className = 'hint-panel-note';
        note.textContent = 'ఒక్కొక్కటిగా, అవసరమైనప్పుడే (One at a time, only when you need it)';
        panel.appendChild(note);
    }

    /**
     * Set up event listeners for modals
     */
    function setupModalListeners() {
        // The help (?) and settings buttons are handled by onboarding.js

        // Stats button
        document.getElementById('stats-button').addEventListener('click', () => {
            showStatsModal();
        });
        
        // Close buttons for all modals
        document.querySelectorAll('.close-button').forEach(button => {
            button.addEventListener('click', () => {
                const modal = button.closest('.modal');
                modal.classList.remove('show');
                setTimeout(() => {
                    modal.classList.add('hidden');
                }, 300);
            });
        });
    }
    
    /**
     * Show the statistics modal
     */
    function showStatsModal() {
        const stats = GameStorage.getStatistics();
        const statsContainer = document.getElementById('stats-container');
        
        // Set up statistics content
        statsContainer.innerHTML = `
            <div class="stat-item">
                <div class="stat-number">${stats.gamesPlayed}</div>
                <div class="stat-text">ఆటలు<br>(Games)</div>
            </div>
            <div class="stat-item">
                <div class="stat-number">${Math.round((stats.gamesWon / Math.max(1, stats.gamesPlayed)) * 100)}%</div>
                <div class="stat-text">విజయాలు<br>(Wins)</div>
            </div>
            <div class="stat-item">
                <div class="stat-number">${stats.currentStreak}</div>
                <div class="stat-text">ప్రస్తుత వరుస<br>(Current Streak)</div>
            </div>
            <div class="stat-item">
                <div class="stat-number">${stats.maxStreak}</div>
                <div class="stat-text">గరిష్ట వరుస<br>(Max Streak)</div>
            </div>
        `;
        
        // Add guess distribution
        const distributionHTML = `
            <h3>ఊహలు పంపిణీ (Guess Distribution)</h3>
            <div class="guess-distribution">
                ${Object.entries(stats.guessDistribution).map(([guess, count]) => `
                    <div class="distribution-row">
                        <div class="guess-number">${guess}</div>
                        <div class="guess-bar-container">
                            <div class="guess-bar" style="width: ${Math.max(5, count * 5)}%;">
                                ${count}
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
        
        statsContainer.innerHTML += distributionHTML;
        
        // Show modal
        const statsModal = document.getElementById('stats-modal');
        statsModal.classList.remove('hidden');
        statsModal.classList.add('show');
    }
    
    // Public API
    // ---------------------------------------------------------------------
    // Sharing: a spoiler-free result grid with a Telugu header
    // ---------------------------------------------------------------------
    const TELUGU_MONTHS = ['జనవరి', 'ఫిబ్రవరి', 'మార్చి', 'ఏప్రిల్', 'మే', 'జూన్',
        'జూలై', 'ఆగస్టు', 'సెప్టెంబర్', 'అక్టోబర్', 'నవంబర్', 'డిసెంబర్'];

    /**
     * e.g.
     *   Wordulu · 20 డిసెంబర్
     *   3/6 · 🔥 5 · 💡 1
     *
     *   🟨🟩⬛
     *   🟩🟩🟩
     *
     *   ఈరోజు తెలుగు పదం మీరు కనుక్కోగలరా? 👇
     *   https://wordulu.netlify.app
     */
    function getShareText() {
        const [, m, d] = (state.date || DailyChallenge.getDateKey()).split('-').map(Number);
        const score = state.gameStatus === 'won' ? `${state.guesses.length}/${CONFIG.MAX_ATTEMPTS}` : `X/${CONFIG.MAX_ATTEMPTS}`;
        const stats = GameStorage.getStatistics();
        const extras = [score];
        if (state.gameStatus === 'won' && stats.currentStreak > 1) extras.push(`🔥 ${stats.currentStreak}`);
        if (state.hintsRevealed.length) extras.push(`💡 ${state.hintsRevealed.length}`);

        const grid = state.guesses.map(guess => evaluateGuess(guess)
            .map(r => r.status === 'correct' ? '🟩' : r.status === 'present' ? '🟨' : '⬛').join('')).join('\n');

        const url = (typeof SiteConfig !== 'undefined' && SiteConfig.siteUrl) || location.origin;
        return `Wordulu · ${d} ${TELUGU_MONTHS[m - 1]}\n${extras.join(' · ')}\n\n${grid}\n\n` +
            `ఈరోజు తెలుగు పదం మీరు కనుక్కోగలరా? 👇\n${url}`;
    }

    return {
        init,
        handleKeyInput,
        setGuessText,
        getShareText,
        showNotification,
        getWordLength: () => state.targetWordParts.length,
        getProgress: () => ({ status: state.gameStatus, guesses: state.guesses.length }),
        CONFIG
    };
})();