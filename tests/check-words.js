#!/usr/bin/env node
/**
 * Checks the word lists and the letter splitter. Run from the repo root:
 *
 *   node tests/check-words.js
 *
 * - Every word is made of Telugu characters only (no look-alikes from
 *   other scripts, like the Hindi vowel sign ि in place of ి)
 * - Every possible daily answer splits into 2-5 whole letters, none of
 *   them a lone sign such as ్ (which would show as an unfillable tile)
 * - The splitter agrees with the official Unicode rules, using the
 *   runtime's Intl.Segmenter as the reference when it supports them
 * - English-letter typing still turns into the expected Telugu
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// The game's scripts are written for the browser; give them what they need
global.window = global;
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { log, warn } = console;
console.log = () => {};
console.warn = () => {};
for (const file of ['telugu-utils.js', 'word-list.js', 'transliterate.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8')
        .replace(/^const (\w+) =/m, 'global.$1 =');
    vm.runInThisContext(source, { filename: file });
}
console.log = log;
console.warn = warn;
// The game logs a lot while it works; keep the report readable
const silently = fn => {
    console.log = console.warn = () => {};
    try { return fn(); } finally { console.log = log; console.warn = warn; }
};

const { splitTeluguWord, isTeluguWord, isVowel } = TeluguUtils;
let failures = 0;
function fail(message) {
    failures++;
    console.log('  ✗ ' + message);
}
function section(title) {
    console.log('\n' + title);
}

const allWords = TeluguWordList.mainWordList;
const answers = TeluguWordList.targetWordList;

section(`1. Only Telugu characters (${allWords.length} dictionary + ${answers.length} answers)`);
for (const word of new Set([...allWords, ...answers])) {
    if (!isTeluguWord(word)) {
        const odd = [...word].filter(ch => !isTeluguWord(ch))
            .map(ch => `${ch} (U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`);
        fail(`"${word}" has non-Telugu characters: ${odd.join(', ')}`);
    }
}

section('2. Daily answers split into whole letters, and the picker only gives 2-5');
const skipped = answers.filter(word => {
    const n = splitTeluguWord(word).length;
    return n < 2 || n > 5;
});
if (skipped.length) {
    console.log(`  (the picker skips ${skipped.length} answer-list word(s) that don't fit the grid: ${skipped.join(', ')})`);
}
const start = new Date(2026, 0, 1);
for (let day = 0; day < 365 * 5; day++) {
    const date = new Date(start);
    date.setDate(start.getDate() + day);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const word = TeluguWordList.getWordOfDay(key);
    const n = splitTeluguWord(word).length;
    if (n < 2 || n > 5) fail(`${key} would get "${word}" (${n} letters)`);
}
for (const word of answers) {
    const parts = splitTeluguWord(word);
    for (const part of parts) {
        const first = part[0];
        const startsWell = isVowel(first) || /[\u0C15-\u0C39\u0C58-\u0C5A\u0C5D]/.test(first);
        if (!startsWell) fail(`"${word}" has a tile that is just a sign: "${part}" in ${parts.join(' | ')}`);
    }
}

section('3. Known tricky words split correctly');
const EXPECTED = {
    'పుస్తకాలు': 'పు|స్త|కా|లు',
    'రాష్ట్రం': 'రా|ష్ట్రం',
    'స్త్రీ': 'స్త్రీ',
    'లక్ష్మి': 'ల|క్ష్మి',
    'పేపర్': 'పే|ప|ర్',
    'బాటిల్': 'బా|టి|ల్',
    'హెలికాప్టర్': 'హె|లి|కా|ప్ట|ర్',
    'నాఁడు': 'నాఁ|డు',
    'సమీపం': 'స|మీ|పం',
    'అమ్మ': 'అ|మ్మ',
    'ఋషి': 'ఋ|షి',
    'గది': 'గ|ది'
};
for (const [word, expected] of Object.entries(EXPECTED)) {
    const actual = splitTeluguWord(word).join('|');
    if (actual !== expected) fail(`"${word}": got ${actual}, expected ${expected}`);
}

section('4. Agrees with the Unicode rules (Intl.Segmenter)');
let reference = null;
if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const segmenter = new Intl.Segmenter('te', { granularity: 'grapheme' });
    const segment = word => [...segmenter.segment(word)].map(s => s.segment);
    // Older runtimes split conjuncts apart; only compare when it has the
    // Unicode 15.1 rules
    if (segment('స్త్రీ').length === 1) reference = segment;
}
if (!reference) {
    console.log('  (skipped: this Node version predates the Unicode 15.1 letter rules)');
} else {
    let compared = 0;
    for (const word of new Set([...allWords, ...answers, ...Object.keys(EXPECTED)])) {
        compared++;
        const ours = splitTeluguWord(word).join('|');
        const theirs = reference(word).join('|');
        if (ours !== theirs) fail(`"${word}": ours ${ours}, Unicode ${theirs}`);
    }
    console.log(`  compared ${compared} words`);
}

section('5. English letters -> Telugu');
const TYPING = {
    amma: 'అమ్మ',
    manchi: 'మంచి',
    telugu: 'తెలుగు',
    samipam: 'సమీపం',   // forgiving match: సమిపం isn't a word, సమీపం is
    kitiki: 'కిటికీ',
    kiTikI: 'కిటికీ',
    pEpar: 'పేపర్'
};
for (const [latin, expected] of Object.entries(TYPING)) {
    const result = silently(() => TeluguTranslit.bestMatch(latin, splitTeluguWord(expected).length));
    // అమ్మ isn't in the dictionary but అమ్మా is, so accept either
    const ok = result.telugu === expected || (latin === 'amma' && result.telugu === 'అమ్మా');
    if (!ok) fail(`"${latin}": got ${result.telugu}, expected ${expected}`);
}

console.log(failures ? `\n${failures} problem(s) found` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
