/**
 * Telugu-Utils.js
 * Utility functions and data structures for handling Telugu script in the Wordle game.
 */

const TeluguUtils = (function() {
    // Telugu vowels (అచ్చులు)
    const vowels = {
        // Independent vowels
        'అ': { type: 'vowel', transliteration: 'a', code: '\u0C05' },
        'ఆ': { type: 'vowel', transliteration: 'aa', code: '\u0C06' },
        'ఇ': { type: 'vowel', transliteration: 'i', code: '\u0C07' },
        'ఈ': { type: 'vowel', transliteration: 'ii', code: '\u0C08' },
        'ఉ': { type: 'vowel', transliteration: 'u', code: '\u0C09' },
        'ఊ': { type: 'vowel', transliteration: 'uu', code: '\u0C0A' },
        'ఋ': { type: 'vowel', transliteration: 'ru', code: '\u0C0B' },
        'ౠ': { type: 'vowel', transliteration: 'ruu', code: '\u0C60' },
        'ఌ': { type: 'vowel', transliteration: 'lu', code: '\u0C0C' },
        'ౡ': { type: 'vowel', transliteration: 'luu', code: '\u0C61' },
        'ఎ': { type: 'vowel', transliteration: 'e', code: '\u0C0E' },
        'ఏ': { type: 'vowel', transliteration: 'ee', code: '\u0C0F' },
        'ఐ': { type: 'vowel', transliteration: 'ai', code: '\u0C10' },
        'ఒ': { type: 'vowel', transliteration: 'o', code: '\u0C12' },
        'ఓ': { type: 'vowel', transliteration: 'oo', code: '\u0C13' },
        'ఔ': { type: 'vowel', transliteration: 'au', code: '\u0C14' },
        'అం': { type: 'vowel', transliteration: 'am', code: '\u0C05\u0C02' },
        'అః': { type: 'vowel', transliteration: 'aha', code: '\u0C05\u0C03' }
    };

    // Vowel diacritics (గుణింతాలు)
    const vowelDiacritics = {
        'ా': { baseVowel: 'ఆ', transliteration: 'aa', code: '\u0C3E' },
        'ి': { baseVowel: 'ఇ', transliteration: 'i', code: '\u0C3F' },
        'ీ': { baseVowel: 'ఈ', transliteration: 'ii', code: '\u0C40' },
        'ు': { baseVowel: 'ఉ', transliteration: 'u', code: '\u0C41' },
        'ూ': { baseVowel: 'ఊ', transliteration: 'uu', code: '\u0C42' },
        'ృ': { baseVowel: 'ఋ', transliteration: 'ru', code: '\u0C43' },
        'ౄ': { baseVowel: 'ౠ', transliteration: 'ruu', code: '\u0C44' },
        'ౢ': { baseVowel: 'ఌ', transliteration: 'lu', code: '\u0C62' },
        'ౣ': { baseVowel: 'ౡ', transliteration: 'luu', code: '\u0C63' },
        'ె': { baseVowel: 'ఎ', transliteration: 'e', code: '\u0C46' },
        'ే': { baseVowel: 'ఏ', transliteration: 'ee', code: '\u0C47' },
        'ై': { baseVowel: 'ఐ', transliteration: 'ai', code: '\u0C48' },
        'ొ': { baseVowel: 'ఒ', transliteration: 'o', code: '\u0C4A' },
        'ో': { baseVowel: 'ఓ', transliteration: 'oo', code: '\u0C4B' },
        'ౌ': { baseVowel: 'ఔ', transliteration: 'au', code: '\u0C4C' },
        'ం': { baseVowel: 'అం', transliteration: 'am', code: '\u0C02' },  // Anusvara
        'ః': { baseVowel: 'అః', transliteration: 'aha', code: '\u0C03' }  // Visarga
    };

    // Special modifiers
    const specialModifiers = {
        '్': { type: 'virama', transliteration: '', code: '\u0C4D' }, // Virama/Pollu - Suppresses inherent vowel
        '్‌': { type: 'zwnj', transliteration: '', code: '\u0C4D\u200C' }, // Virama + ZWNJ
        '్‍': { type: 'zwj', transliteration: '', code: '\u0C4D\u200D' }  // Virama + ZWJ
    };

    // Telugu consonants (హల్లులు)
    const consonants = {
        'క': { type: 'consonant', transliteration: 'ka', code: '\u0C15' },
        'ఖ': { type: 'consonant', transliteration: 'kha', code: '\u0C16' },
        'గ': { type: 'consonant', transliteration: 'ga', code: '\u0C17' },
        'ఘ': { type: 'consonant', transliteration: 'gha', code: '\u0C18' },
        'ఙ': { type: 'consonant', transliteration: 'nga', code: '\u0C19' },
        'చ': { type: 'consonant', transliteration: 'cha', code: '\u0C1A' },
        'ఛ': { type: 'consonant', transliteration: 'chha', code: '\u0C1B' },
        'జ': { type: 'consonant', transliteration: 'ja', code: '\u0C1C' },
        'ఝ': { type: 'consonant', transliteration: 'jha', code: '\u0C1D' },
        'ఞ': { type: 'consonant', transliteration: 'nya', code: '\u0C1E' },
        'ట': { type: 'consonant', transliteration: 'ta', code: '\u0C1F' },
        'ఠ': { type: 'consonant', transliteration: 'tha', code: '\u0C20' },
        'డ': { type: 'consonant', transliteration: 'da', code: '\u0C21' },
        'ఢ': { type: 'consonant', transliteration: 'dha', code: '\u0C22' },
        'ణ': { type: 'consonant', transliteration: 'na', code: '\u0C23' },
        'త': { type: 'consonant', transliteration: 'ta', code: '\u0C24' },
        'థ': { type: 'consonant', transliteration: 'tha', code: '\u0C25' },
        'ద': { type: 'consonant', transliteration: 'da', code: '\u0C26' },
        'ధ': { type: 'consonant', transliteration: 'dha', code: '\u0C27' },
        'న': { type: 'consonant', transliteration: 'na', code: '\u0C28' },
        'ప': { type: 'consonant', transliteration: 'pa', code: '\u0C2A' },
        'ఫ': { type: 'consonant', transliteration: 'pha', code: '\u0C2B' },
        'బ': { type: 'consonant', transliteration: 'ba', code: '\u0C2C' },
        'భ': { type: 'consonant', transliteration: 'bha', code: '\u0C2D' },
        'మ': { type: 'consonant', transliteration: 'ma', code: '\u0C2E' },
        'య': { type: 'consonant', transliteration: 'ya', code: '\u0C2F' },
        'ర': { type: 'consonant', transliteration: 'ra', code: '\u0C30' },
        'ఱ': { type: 'consonant', transliteration: 'rra', code: '\u0C31' }, // RRA
        'ల': { type: 'consonant', transliteration: 'la', code: '\u0C32' },
        'ళ': { type: 'consonant', transliteration: 'lla', code: '\u0C33' }, // LLA
        'వ': { type: 'consonant', transliteration: 'va', code: '\u0C35' },
        'శ': { type: 'consonant', transliteration: 'sha', code: '\u0C36' },
        'ష': { type: 'consonant', transliteration: 'sha', code: '\u0C37' },
        'స': { type: 'consonant', transliteration: 'sa', code: '\u0C38' },
        'హ': { type: 'consonant', transliteration: 'ha', code: '\u0C39' },
        'క్ష': { type: 'consonant', transliteration: 'ksha', code: '\u0C15\u0C4D\u0C37' }, // Special compound
        'ఋ': { type: 'both', transliteration: 'ru', code: '\u0C0B' } // Treated as both vowel and consonant in some contexts
    };

    // Common telugu digits
    const digits = {
        '౦': { value: 0, code: '\u0C66' },
        '౧': { value: 1, code: '\u0C67' },
        '౨': { value: 2, code: '\u0C68' },
        '౩': { value: 3, code: '\u0C69' },
        '౪': { value: 4, code: '\u0C6A' },
        '౫': { value: 5, code: '\u0C6B' },
        '౬': { value: 6, code: '\u0C6C' },
        '౭': { value: 7, code: '\u0C6D' },
        '౮': { value: 8, code: '\u0C6E' },
        '౯': { value: 9, code: '\u0C6F' }
    };

    // Helper function to check if a character is a vowel
    function isVowel(char) {
        return vowels.hasOwnProperty(char);
    }

    // Helper function to check if a character is a consonant
    function isConsonant(char) {
        return consonants.hasOwnProperty(char);
    }

    // Helper function to check if a character is a vowel diacritic
    function isVowelDiacritic(char) {
        return vowelDiacritics.hasOwnProperty(char);
    }

    // Helper function to check if a character is Virama (Pollu)
    function isVirama(char) {
        return char === '్';
    }

    // Helper function to normalize Telugu text (handle special cases and conjuncts)
    function normalizeTeluguText(text) {
        if (!text) return text;

        // Apply Unicode NFC (Canonical Composition) normalization
        // This ensures that characters with multiple representations are standardized
        // For example, base+diacritic combinations vs precomposed characters
        text = text.normalize('NFC');

        // Remove standalone zero-width characters (but keep them if part of valid conjuncts)
        // ZWNJ (U+200C) and ZWJ (U+200D) can be significant in Telugu conjuncts
        // We only remove them if they appear in isolation
        text = text.replace(/(?<!్)[\u200C\u200D](?!్)/g, '');

        // Normalize multiple spaces to single space
        text = text.replace(/\s+/g, ' ').trim();

        return text;
    }

    // Generate all possible consonant-vowel combinations
    function generateConsonantVowelCombinations() {
        const combinations = {};
        
        for (const consonant in consonants) {
            if (consonants.hasOwnProperty(consonant)) {
                // Base consonant with inherent 'a' sound
                combinations[consonant] = consonant;
                
                // Consonant with various vowel diacritics
                for (const diacritic in vowelDiacritics) {
                    if (vowelDiacritics.hasOwnProperty(diacritic)) {
                        // Skip some uncommon combinations
                        combinations[consonant + diacritic] = consonant + diacritic;
                    }
                }
                
                // Consonant with virama (no vowel)
                combinations[consonant + '్'] = consonant + '్';
            }
        }
        
        return combinations;
    }

    // ------------------------------------------------------------------
    // Splitting a word into letters (aksharas), one per tile
    //
    // Follows the Unicode rule for Telugu letter clusters (the same one
    // modern browsers use, Unicode 15.1+): a letter is a vowel, or one or
    // more consonants joined by pollu (్), plus any vowel sign and ం ః ఁ.
    //   పుస్తకాలు -> పు|స్త|కా|లు     రాష్ట్రం -> రా|ష్ట్రం
    //   పేపర్ -> పే|ప|ర్ (a final pollu stays with its consonant)
    // We use our own code rather than the browser's, so every phone splits
    // a word the same way (older browsers split conjuncts apart, which
    // would give players different grids for the same word).
    // ------------------------------------------------------------------
    const VIRAMA = '\u0C4D';
    const ZWJ = '\u200D';
    const ZWNJ = '\u200C';

    function isConsonantChar(ch) {
        const cp = ch.codePointAt(0);
        return (cp >= 0x0C15 && cp <= 0x0C39) || (cp >= 0x0C58 && cp <= 0x0C5A) || cp === 0x0C5D;
    }

    // Marks that attach to the letter before them: ఀ ఁ ం ః ఄ, nukta,
    // vowel signs, length marks, vocalic l/ll signs
    function isCombiningMark(ch) {
        const cp = ch.codePointAt(0);
        return (cp >= 0x0C00 && cp <= 0x0C04) || cp === 0x0C3C ||
            (cp >= 0x0C3E && cp <= 0x0C4C) || cp === 0x0C55 || cp === 0x0C56 ||
            cp === 0x0C62 || cp === 0x0C63;
    }

    function splitTeluguWord(word) {
        const parts = [];
        if (!word) return parts;

        let current = '';
        let joinNext = false; // the last mark was pollu, so a consonant joins this letter

        for (const ch of word) {
            if (isConsonantChar(ch)) {
                if (current && joinNext) {
                    current += ch;
                } else {
                    if (current) parts.push(current);
                    current = ch;
                }
                joinNext = false;
            } else if (ch === VIRAMA) {
                current += ch;
                joinNext = current.length > 1;
            } else if (ch === ZWJ) {
                current += ch; // keeps a pending join (explicit half-form)
            } else if (ch === ZWNJ) {
                current += ch;
                joinNext = false; // explicitly breaks the conjunct
            } else if (isCombiningMark(ch)) {
                current += ch;
                joinNext = false;
            } else {
                // Independent vowel, digit, or anything else starts a new letter
                if (current) parts.push(current);
                current = ch;
                joinNext = false;
            }
        }
        if (current) parts.push(current);
        return parts;
    }

    /**
     * Is this made only of Telugu letters? Catches look-alike characters
     * from other scripts, e.g. the Hindi vowel sign ि (U+093F) in place of
     * the Telugu ి (U+0C3F), which look the same but never match.
     */
    function isTeluguWord(word) {
        return !!word && /^[\u0C00-\u0C7F\u200C\u200D]+$/.test(word);
    }

    // Compare two Telugu characters (or character combinations) for equality
    function compareTeluguChars(char1, char2) {
        // Normalize both characters first
        const norm1 = normalizeTeluguText(char1);
        const norm2 = normalizeTeluguText(char2);
        
        return norm1 === norm2;
    }

    // Get all Telugu characters for keyboard layout
    function getAllTeluguChars() {
        const allChars = {
            vowels: Object.keys(vowels),
            consonants: Object.keys(consonants),
            vowelDiacritics: Object.keys(vowelDiacritics),
            combinations: generateConsonantVowelCombinations()
        };
        
        return allChars;
    }

    /**
     * Extract the base consonant from a Telugu syllable
     * For example: 'కా' -> 'క', 'కి' -> 'క', 'క' -> 'క'
     * @param {string} syllable - A Telugu syllable (one unit)
     * @returns {string} The base consonant, or the original if it's a vowel
     */
    function getBaseConsonant(syllable) {
        if (!syllable || syllable.length === 0) return syllable;

        // Normalize first
        syllable = normalizeTeluguText(syllable);

        // If it's a standalone vowel, return as-is
        if (isVowel(syllable)) {
            return syllable;
        }

        // Get the first character - this is typically the base consonant
        const firstChar = syllable[0];

        // If the first character is a consonant, that's our base
        if (isConsonant(firstChar)) {
            return firstChar;
        }

        // For complex cases (conjuncts), just return the first character
        return firstChar;
    }

    /**
     * Check if two syllables have the same base consonant but different vowel signs
     * @param {string} syllable1 - First syllable
     * @param {string} syllable2 - Second syllable
     * @returns {boolean} True if same base consonant but different overall
     */
    function hasSameBaseConsonant(syllable1, syllable2) {
        // Normalize both
        syllable1 = normalizeTeluguText(syllable1);
        syllable2 = normalizeTeluguText(syllable2);

        // If they're exactly the same, return false (we want partial matches)
        if (syllable1 === syllable2) {
            return false;
        }

        const base1 = getBaseConsonant(syllable1);
        const base2 = getBaseConsonant(syllable2);

        // Both must be consonants (not standalone vowels)
        if (!isConsonant(base1) || !isConsonant(base2)) {
            return false;
        }

        return base1 === base2;
    }

    // Public API
    return {
        vowels,
        consonants,
        vowelDiacritics,
        specialModifiers,
        isVowel,
        isConsonant,
        isVowelDiacritic,
        isVirama,
        normalizeTeluguText,
        splitTeluguWord,
        isTeluguWord,
        compareTeluguChars,
        getAllTeluguChars,
        generateConsonantVowelCombinations,
        getBaseConsonant,
        hasSameBaseConsonant
    };
})();