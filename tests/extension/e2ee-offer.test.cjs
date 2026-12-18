const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

const script = fs.readFileSync(path.join(__dirname, '../../extension/meet-full-offer.js'), 'utf8');

function call({ enabled = {} } = {}) {
  const delay = 80;
  const timers = new Map();
  let clock = 0, sequence = 0;
  const setTimeout = (fn, ms) => { timers.set(++sequence, { at: clock + ms, fn }); return sequence; };
  function tick(ms) {
    const end = clock + ms;
    while (timers.size) {
      const [id, next] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (next.at > end) break;
      clock = next.at;
      timers.delete(id);
      next.fn();
    }
    clock = end;
  }
  const people = new Map();
  function join(id, offset) {
    const events = new Map();
    const state = { mode: 'auto', count: 2, joined: true, started: null, notice: null };
    const connection = {
      self: { participantId: id }, peers: new Map(), status: 'open',
      on(name, cb) { events.set(name, cb); return () => events.delete(name); },
      send(data, { to }) { setTimeout(() => people.get(to).emit('message', { from: id, data }), delay); },
    };
    const emit = (name, value) => events.get(name)?.(value);
    const ctx = vm.createContext({
      performance: { now: () => clock + offset }, setTimeout, clearTimeout: (id) => timers.delete(id), crypto: { randomUUID },
      document: { documentElement: { lang: 'pt-BR' } },
      MeetRoom: { current: () => ({ connection, meeting: 'abc-defg-hij' }), onConnection: () => () => {}, meetingFromUrl: () => 'abc-defg-hij' },
      MeetMap: { inCall: () => state.joined, callPeopleCount: () => state.count },
      MeetE2ee: { keys: () => ({ peers: connection.peers.size }) },
      MeetMode: { setForCall(mode) { state.mode = mode; state.started = clock; offer.update(mode); return Promise.resolve(); } },
    });
    vm.runInContext(script, ctx);
    const offer = ctx.MeetFullOffer.start({ notify(text, action) {
      const notice = { text, action };
      state.notice = notice;
      return () => { if (state.notice === notice) state.notice = null; };
    }, setMode: (mode) => { void ctx.MeetMode.setForCall(mode); }, enabled: () => enabled[id] !== false });
    const person = { state, connection, offer, emit };
    people.set(id, person);
    return person;
  }
  const a = join('a', 1000), b = join('b', 70000);
  a.connection.peers.set('b', b.connection.self);
  b.connection.peers.set('a', a.connection.self);
  a.offer.update('auto');
  b.offer.update('auto');
  return { a, b, tick };
}

test('offers as the call begins and uses the same start time only with both votes', () => {
  const { a, b, tick } = call();
  tick(1000);
  assert.equal(a.state.notice, null);
  assert.equal(b.state.notice, null);
  tick(100);
  assert.equal(a.state.notice.action.label, 'Aceitar');
  assert.equal(b.state.notice.action.label, 'Aceitar');
  a.state.notice.action.run();
  tick(1000);
  assert.equal(a.state.mode, 'auto');
  assert.equal(b.state.mode, 'auto');
  b.state.notice.action.run();
  tick(1500);
  assert.equal(a.state.mode, 'auto');
  assert.equal(b.state.mode, 'auto');
  tick(1000);
  assert.equal(a.state.mode, 'full');
  assert.equal(b.state.mode, 'full');
  assert.equal(a.state.started, b.state.started);
});

test('declining clears both offers and prevents an automatic retry for that pair', () => {
  const { a, b, tick } = call();
  tick(2500);
  a.state.notice.action.run();
  b.state.notice.action.onDismiss();
  tick(60000);
  assert.equal(a.state.mode, 'auto');
  assert.equal(b.state.mode, 'auto');
  assert.equal(a.state.notice, null);
  assert.equal(b.state.notice, null);
});

test('an offer with just one vote expires without changing either mode', () => {
  const { a, b, tick } = call();
  tick(2500);
  a.state.notice.action.run();
  tick(30000);
  assert.equal(a.state.mode, 'auto');
  assert.equal(b.state.mode, 'auto');
  assert.equal(a.state.notice, null);
  assert.equal(b.state.notice, null);
});

test('a disconnect invalidates a scheduled start', () => {
  const { a, b, tick } = call();
  tick(2500);
  a.state.notice.action.run();
  b.state.notice.action.run();
  tick(1000);
  assert.ok(a.offer.scheduled() && b.offer.scheduled());
  a.connection.status = 'reconnecting';
  a.emit('status');
  b.connection.peers.delete('a');
  b.emit('peer-left');
  tick(3000);
  assert.equal(a.state.mode, 'auto');
  assert.equal(b.state.mode, 'auto');
});

test('a third person restarts the wait even if only two have Meet Enhancer', () => {
  const { a, b, tick } = call();
  tick(1000);
  a.state.count = b.state.count = 3;
  a.offer.update();
  b.offer.update();
  tick(20000);
  assert.equal(a.state.notice, null);
  assert.equal(b.state.notice, null);
  a.state.count = b.state.count = 2;
  a.offer.update();
  b.offer.update();
  tick(999);
  assert.equal(a.state.notice, null);
  assert.equal(b.state.notice, null);
  tick(200);
  assert.equal(a.state.notice.action.label, 'Aceitar');
  assert.equal(b.state.notice.action.label, 'Aceitar');
});

test('“Only when I turn it on” on one side: no offer for either person, the call stays unencrypted', () => {
  const { a, b, tick } = call({ enabled: { b: false } });
  tick(30000);
  assert.equal(a.state.notice, null);
  assert.equal(b.state.notice, null);
  assert.equal(a.state.mode, 'auto');
  assert.equal(b.state.mode, 'auto');
});
