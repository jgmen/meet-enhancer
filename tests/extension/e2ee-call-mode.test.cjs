// The call's shared encryption mode (meet-call-mode.js), without a browser: Full goes off for someone
// without Meet Enhancer and comes back by itself once everyone has it, but not after a person's choice.
//
// Run: node --test tests/extension/e2ee-call-mode.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../../extension/meet-call-mode.js'), 'utf8');

function call() {
  const state = { now: 1000, people: 2, inCall: true, keys: true, mode: 'full', turnedOff: [] };
  const handlers = new Map();
  const connection = {
    status: 'open', self: { participantId: 'me' }, peers: new Map([['peer', {}]]),
    on(type, fn) { handlers.set(type, fn); return () => {}; }, send() {},
  };
  let follow = () => {}, tick = () => {};
  const context = vm.createContext({
    performance: { now: () => state.now }, setInterval: (fn) => { tick = fn; return 1; }, clearInterval() {},
    MeetMap: { inCall: () => state.inCall, callPeopleCount: () => state.people },
    MeetRoom: { current: () => ({ connection, meeting: 'm' }), meetingFromUrl: () => 'm', onConnection: () => () => {} },
    MeetMode: { follow(fn) { follow = fn; return () => {}; }, setForCall(mode) { state.mode = mode; follow(mode); } },
  });
  vm.runInContext(script, context);
  const sync = context.MeetCallMode.start({ onTurnedOff: (reason) => state.turnedOff.push(reason), canRestore: () => state.keys });
  follow('full');
  tick();
  handlers.get('message')({ from: 'peer', data: { ch: 'ui', body: { t: 'call-mode', mode: 'full', v: 0, by: 'me' } } });
  const run = (ms) => { for (let t = 0; t < ms; t += 200) { state.now += 200; tick(); } };
  return { state, sync, run };
}

test('a person without Meet Enhancer turns Full off, and it comes back once they leave', () => {
  const { state, sync, run } = call();
  state.people = 3; run(1400);
  assert.equal(sync.mode(), 'full');
  run(400);
  assert.equal(sync.mode(), 'auto');
  assert.deepEqual(state.turnedOff, ['outsider']);
  run(6000);
  assert.equal(sync.mode(), 'auto', 'still off while they are in the call');
  state.people = 2; run(1800);
  assert.equal(sync.mode(), 'auto');
  run(600);
  assert.equal(sync.mode(), 'full');
  assert.equal(state.mode, 'full');
});

test('Full does not come back without the keys', () => {
  const { state, sync, run } = call();
  state.people = 3; run(2000);
  state.people = 2; state.keys = false; run(5000);
  assert.equal(sync.mode(), 'auto');
  state.keys = true; run(2400);
  assert.equal(sync.mode(), 'full');
});

test('Full turned off by a person stays off', () => {
  const { sync, run } = call();
  sync.set('auto');
  run(10000);
  assert.equal(sync.mode(), 'auto');
});
