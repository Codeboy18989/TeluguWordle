/**
 * transliterate.js
 * Turns English letters into Telugu for the Learner typing level:
 *   amma -> అమ్మ, manchi -> మంచి, samipam -> సమీపం
 *
 * Two steps:
 * 1. A literal conversion (toTelugu) that follows common romanised Telugu:
 *    aa/A = ా, ee/ii = ీ, oo/uu = ూ, T/D/N/L = ట/డ/ణ/ళ, sh = శ, Sh = ష ...
 * 2. A forgiving dictionary match (bestMatch). Learners rarely know
 *    long vs short vowels or త vs ట, so if the literal result is not a word
 *    but a dictionary word sounds the same ("samipam" -> సమీపం), use that.
 */

const TeluguTranslit = (function() {
    const VIRAMA = '్';
    const ANUSVARA = 'ం';

    // Consonants: [latin, telugu]. Longest first is handled by the tokenizer.
    const CONSONANTS = [
        ['chh', 'ఛ'], ['Ch', 'ఛ'], ['ksh', 'క్ష'],
        ['kh', 'ఖ'], ['gh', 'ఘ'], ['ch', 'చ'], ['jh', 'ఝ'],
        ['Th', 'ఠ'], ['Dh', 'ఢ'], ['th', 'థ'], ['dh', 'ధ'],
        ['ph', 'ఫ'], ['bh', 'భ'], ['Sh', 'ష'], ['sh', 'శ'],
        ['k', 'క'], ['g', 'గ'], ['c', 'చ'], ['j', 'జ'], ['z', 'జ'],
        ['T', 'ట'], ['D', 'డ'], ['N', 'ణ'], ['t', 'త'], ['d', 'ద'], ['n', 'న'],
        ['p', 'ప'], ['f', 'ఫ'], ['b', 'బ'], ['m', 'మ'], ['y', 'య'], ['r', 'ర'],
        ['R', 'ర'], ['l', 'ల'], ['L', 'ళ'], ['v', 'వ'], ['w', 'వ'], ['s', 'స'],
        ['S', 'శ'], ['h', 'హ'], ['x', 'క్స'], ['q', 'క']
    ];

    // Vowels: [latin, independent letter, vowel sign after a consonant]
    const VOWELS = [
        ['aa', 'ఆ', 'ా'], ['A', 'ఆ', 'ా'], ['ai', 'ఐ', 'ై'], ['au', 'ఔ', 'ౌ'], ['ou', 'ఔ', 'ౌ'],
        ['a', 'అ', ''],
        ['ii', 'ఈ', 'ీ'], ['ee', 'ఈ', 'ీ'], ['I', 'ఈ', 'ీ'], ['i', 'ఇ', 'ి'],
        ['uu', 'ఊ', 'ూ'], ['oo', 'ఊ', 'ూ'], ['U', 'ఊ', 'ూ'], ['u', 'ఉ', 'ు'],
        ['ae', 'ఏ', 'ే'], ['E', 'ఏ', 'ే'], ['e', 'ఎ', 'ె'],
        ['oa', 'ఓ', 'ో'], ['O', 'ఓ', 'ో'], ['o', 'ఒ', 'ొ']
    ];

    // n/m before these sounds is written as ం (manchi -> మంచి, kampu -> కంపు)
    const NASAL_BEFORE = new Set(['k', 'kh', 'g', 'gh', 'c', 'ch', 'chh', 'Ch', 'j', 'jh', 'z',
        'T', 'Th', 'D', 'Dh', 't', 'th', 'd', 'dh', 'p', 'ph', 'f', 'b', 'bh',
        's', 'sh', 'S', 'Sh', 'ksh']);

    const TOKENS = [
        ...CONSONANTS.map(([latin, telugu]) => ({ latin, type: 'c', telugu })),
        ...VOWELS.map(([latin, letter, sign]) => ({ latin, type: 'v', letter, sign })),
        { latin: 'M', type: 'm', telugu: ANUSVARA },
        { latin: 'H', type: 'm', telugu: 'ః' }
    ].sort((a, b) => b.latin.length - a.latin.length);

    function tokenize(latin) {
        const tokens = [];
        let i = 0;
        while (i < latin.length) {
            const match = TOKENS.find(t => latin.startsWith(t.latin, i));
            if (match) {
                tokens.push(match);
                i += match.latin.length;
            } else {
                i++; // Skip anything we don't know (digits, punctuation)
            }
        }
        return tokens;
    }

    // Is the last letter in `out` a consonant that follows a vowel (not part
    // of a cluster)? Only then can it become ం.
    function afterVowel(out) {
        return out.length > 1 && out[out.length - 2] !== VIRAMA;
    }

    /**
     * Literal conversion of English letters to Telugu.
     * @param {string} latin
     * @returns {string}
     */
    function toTelugu(latin) {
        const out = [];
        let pending = null; // consonant token waiting for its vowel

        tokens: for (const token of tokenize(latin || '')) {
            if (token.type === 'c') {
                if (pending) {
                    const isNasal = pending.latin === 'n' || pending.latin === 'm';
                    if (isNasal && afterVowel(out) && NASAL_BEFORE.has(token.latin)) {
                        out[out.length - 1] = ANUSVARA;
                    } else {
                        out.push(VIRAMA);
                    }
                }
                out.push(token.telugu);
                pending = token;
                continue tokens;
            }
            if (token.type === 'v') {
                out.push(pending ? token.sign : token.letter);
            } else {
                out.push(token.telugu);
            }
            pending = null;
        }

        // A word ending in m is usually ం (samipam -> సమీపం). Any other
        // last consonant keeps its built-in "a" (nagar -> నగర) so a
        // half-typed word never takes an extra tile.
        if (pending && pending.latin === 'm' && afterVowel(out)) {
            out[out.length - 1] = ANUSVARA;
        }
        return out.join('');
    }

    // ---------------------------------------------------------------------
    // Forgiving match: a "sound skeleton" that ignores the details learners
    // usually get wrong (vowel length, retroflex vs dental, aspiration,
    // doubled letters, ం vs న్)
    // ---------------------------------------------------------------------
    const LOOSE = {
        'క': 'k', 'ఖ': 'k', 'గ': 'g', 'ఘ': 'g', 'ఙ': 'n',
        'చ': 'c', 'ఛ': 'c', 'జ': 'j', 'ఝ': 'j', 'ఞ': 'n',
        'ట': 't', 'ఠ': 't', 'డ': 'd', 'ఢ': 'd', 'ణ': 'n',
        'త': 't', 'థ': 't', 'ద': 'd', 'ధ': 'd', 'న': 'n',
        'ప': 'p', 'ఫ': 'p', 'బ': 'b', 'భ': 'b', 'మ': 'm',
        'య': 'y', 'ర': 'r', 'ఱ': 'r', 'ల': 'l', 'ళ': 'l', 'వ': 'v',
        'శ': 's', 'ష': 's', 'స': 's', 'హ': 'h',
        'అ': 'a', 'ఆ': 'a', 'ఇ': 'i', 'ఈ': 'i', 'ఉ': 'u', 'ఊ': 'u', 'ఋ': 'r',
        'ఎ': 'e', 'ఏ': 'e', 'ఐ': 'ai', 'ఒ': 'o', 'ఓ': 'o', 'ఔ': 'au',
        'ా': '', 'ి': 'i', 'ీ': 'i', 'ు': 'u', 'ూ': 'u', 'ృ': 'r',
        'ె': 'e', 'ే': 'e', 'ై': 'ai', 'ొ': 'o', 'ో': 'o', 'ౌ': 'au',
        '్': '', 'ం': 'n', 'ఁ': 'n', 'ః': 'h'
    };

    function looseKey(telugu) {
        let key = '';
        for (const ch of telugu || '') {
            const part = LOOSE[ch];
            if (part === undefined || part === '') continue;
            // Collapse doubled sounds: పకన and పక్కన sound alike to a learner
            if (key.endsWith(part) && part.length === 1 && 'aeiou'.indexOf(part) === -1) continue;
            key += part;
        }
        return key;
    }

    function editDistance(a, b) {
        const x = [...a], y = [...b];
        let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
        for (let i = 1; i <= x.length; i++) {
            const cur = [i];
            for (let j = 1; j <= y.length; j++) {
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
            }
            prev = cur;
        }
        return prev[y.length];
    }

    let index = null;
    let indexedCount = -1;

    function getIndex() {
        const words = (typeof TeluguWordList !== 'undefined') ? TeluguWordList.getAllWords() : [];
        if (!index || words.length !== indexedCount) {
            index = new Map();
            for (const word of words) {
                const key = looseKey(word);
                if (!index.has(key)) index.set(key, []);
                index.get(key).push(word);
            }
            indexedCount = words.length;
        }
        return index;
    }

    function unitCount(word) {
        return TeluguUtils.splitTeluguWord(word).length;
    }

    /**
     * Convert English letters to the Telugu the player most likely means.
     * @param {string} latin
     * @param {number} [wordLength] - only look for a dictionary match once the
     *   word fills this many tiles, so letters don't jump around mid-word
     * @returns {{literal: string, telugu: string, inDictionary: boolean}}
     */
    function bestMatch(latin, wordLength) {
        const literal = toTelugu(latin);
        if (!literal) return { literal, telugu: '', inDictionary: false };
        if (TeluguWordList.isValidWord(literal)) return { literal, telugu: literal, inDictionary: true };

        const units = unitCount(literal);
        if (wordLength && units !== wordLength) return { literal, telugu: literal, inDictionary: false };
        const candidates = getIndex().get(looseKey(literal)) || [];
        let best = null;
        let bestScore = Infinity;
        for (const word of candidates) {
            if (unitCount(word) !== units) continue;
            const score = editDistance(literal, word);
            if (score < bestScore) {
                best = word;
                bestScore = score;
            }
        }
        return best
            ? { literal, telugu: best, inDictionary: true }
            : { literal, telugu: literal, inDictionary: false };
    }

    return {
        toTelugu,
        looseKey,
        bestMatch
    };
})();
