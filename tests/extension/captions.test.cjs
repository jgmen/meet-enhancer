// Meet Enhancer captions (extension/meet-captions.js): the parts that decide what shows.
//   node tests/extension/captions.test.cjs
const assert = require('node:assert/strict');
const { effective, blocks, parseColor, contrast, plateFor, plateOf, HOLD_MS, MAX_BLOCKS } = require('../../extension/meet-captions.js');

// Which captions show: ours only while the transcription runs.
assert.equal(effective({ provider: 'enhancer', running: true }), 'enhancer');
assert.equal(effective({ provider: 'enhancer', running: false }), 'meet', 'transcription stopped: Meet\'s captions');
assert.equal(effective({ provider: 'meet', running: true }), 'meet');
assert.equal(effective({ provider: undefined, running: true }), 'meet');

// Blocks: consecutive words of one person together, in speaking order.
const now = 100_000;
const e = (id, speaker, start, text, extra = {}) => ({ id, speaker, start, text, final: true, self: false, seenAt: now - 1000, ...extra });
let b = blocks([e('a', 'Ana', 1, 'Bom dia.'), e('b', 'Ana', 2, 'Vamos começar.'), e('c', 'Rui', 3, 'Oi!')], { now });
assert.deepEqual(b.map((x) => [x.name, x.text]), [['Ana', 'Bom dia. Vamos começar.'], ['Rui', 'Oi!']]);
assert.deepEqual(b[0].ids, ['a', 'b']);

// Out of order arrivals are sorted by when the speech started.
b = blocks([e('c', 'Rui', 3, 'Oi!'), e('a', 'Ana', 1, 'Bom dia.')], { now });
assert.deepEqual(b.map((x) => x.name), ['Ana', 'Rui']);

// Only the last MAX_BLOCKS blocks.
b = blocks([e('a', 'Ana', 1, 'um'), e('b', 'Rui', 2, 'dois'), e('c', 'Ana', 3, 'três')], { now });
assert.equal(b.length, MAX_BLOCKS);
assert.deepEqual(b.map((x) => x.text), ['dois', 'três']);

// Captions leave HOLD_MS after their last change; an interim that keeps changing stays.
b = blocks([e('a', 'Ana', 1, 'velho', { seenAt: now - HOLD_MS - 1 }), e('b', 'Rui', 2, 'falando', { final: false, seenAt: now - 200 })], { now });
assert.deepEqual(b.map((x) => x.text), ['falando']);
assert.equal(b[0].final, false, 'an interim block is not final');
assert.equal(blocks([e('a', 'Ana', 1, 'x', { seenAt: now - HOLD_MS - 1 })], { now }).length, 0);

// Empty text, unknown speakers and this computer's microphone.
b = blocks([e('a', null, 1, ''), e('b', null, 2, 'alguém'), e('c', null, 3, 'eu', { self: true })], { now });
assert.deepEqual(b.map((x) => [x.name, x.self, x.text]), [[null, false, 'alguém'], [null, true, 'eu']]);
// Someone named like the microphone's owner is still another source.
b = blocks([e('a', 'Joao', 1, 'remoto'), e('b', 'Joao', 2, 'local', { self: true })], { now });
assert.equal(b.length, 2);

// Colors and contrast: a plate only when Meet's caption color would not read on what is behind.
assert.deepEqual(parseColor('rgb(255, 255, 255)'), [255, 255, 255, 1]);
assert.deepEqual(parseColor('rgba(0, 0, 0, 0)'), [0, 0, 0, 0]);
assert.deepEqual(parseColor('#f6f7f9'), [246, 247, 249, 1]);
assert.equal(parseColor('transparent'), null);
assert.ok(Math.abs(contrast([255, 255, 255], [0, 0, 0]) - 21) < 1e-9);
assert.equal(plateFor('rgb(255, 255, 255)', 'rgb(19, 19, 20)'), null, 'white on Meet\'s dark stage');
assert.equal(plateFor('rgb(255, 255, 255)', 'rgb(246, 247, 249)'), 'dark', 'white on the light theme');
assert.equal(plateFor('rgb(255, 255, 0)', 'rgb(246, 247, 249)'), 'dark', 'yellow on the light theme');
assert.equal(plateFor('rgb(0, 0, 0)', 'rgb(246, 247, 249)'), null, 'black on the light theme');
assert.equal(plateFor('rgb(0, 0, 0)', 'rgb(19, 19, 20)'), 'light', 'black on the dark stage');
assert.equal(plateFor('rgb(0, 0, 255)', 'rgb(19, 19, 20)'), 'light', 'blue on the dark stage');

// Over video ours always sit on a plate: dark, light only for text that would not read on dark.
assert.equal(plateOf('rgb(255, 255, 255)'), 'dark');
assert.equal(plateOf('rgb(255, 255, 0)'), 'dark');
assert.equal(plateOf('rgb(0, 0, 0)'), 'light');
assert.equal(plateOf('rgb(0, 0, 255)'), 'light');
assert.equal(plateOf('nonsense'), 'dark');

console.log('Captions: all cases passed');
