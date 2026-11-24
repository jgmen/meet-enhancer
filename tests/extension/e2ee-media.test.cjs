const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(require.resolve('../../extension/meet-e2ee.js'), 'utf8');
const liveTrack = (kind) => ({ kind, readyState: 'live' });

function load({ full = true } = {}) {
  class Sender {
    constructor(track, fail) { this.track = track; this.fail = fail; }
    get transform() { return this.installed; }
    set transform(value) {
      if (this.fail) throw Error('fixture could not install transform');
      this.installed = value;
    }
    replaceTrack(track) { this.track = track; return Promise.resolve(); }
  }
  class Receiver { constructor(kind) { this.track = liveTrack(kind); } }
  class PeerConnection {
    signalingState = 'stable';
    transceivers = [];
    getTransceivers() { return this.transceivers; }
    addTransceiver(track, { fail = false } = {}) {
      const receiver = new Receiver(typeof track === 'string' ? track : track.kind);
      const sender = new Sender(typeof track === 'string' ? null : track, fail);
      const transceiver = {
        sender, receiver, direction: 'sendrecv',
        stop() { this.direction = 'stopped'; this.receiver.track.readyState = 'ended'; },
      };
      this.transceivers.push(transceiver);
      return transceiver;
    }
    addTrack(track) { return this.addTransceiver(track).sender; }
    setRemoteDescription() { return Promise.resolve(); }
    setLocalDescription() { return Promise.resolve(); }
    addEventListener() {}
  }
  class Worker {
    constructor() { Worker.instance = this; }
    postMessage(message) { this.lastMessage = message; }
  }
  const window = {};
  runInNewContext(source, {
    window, Blob, DOMException, URL, Worker, addEventListener() {},
    console: { warn() {} }, localStorage: { getItem: () => full ? 'on' : null },
    RTCPeerConnection: PeerConnection, RTCRtpSender: Sender, RTCRtpReceiver: Receiver, RTCRtpScriptTransform: class {},
  });
  return { e2ee: window.__meetEnhancerE2ee, pc: new PeerConnection(), worker: () => Worker.instance };
}

test('a failed video sender is stopped even when other video transforms work', async () => {
  const { e2ee, pc } = load();
  const working = pc.addTransceiver(liveTrack('video'));
  const failing = pc.addTransceiver(liveTrack('video'), { fail: true });
  const receiveOnly = pc.addTransceiver('video', { fail: true });
  assert.equal(working.direction, 'sendrecv');
  assert.equal(failing.direction, 'stopped');
  assert.equal(e2ee.status().video.senders, 1);
  assert.equal(e2ee.status().video.receivers, 2);
  assert.equal(e2ee.status().video.blocked, 1);

  await assert.rejects(receiveOnly.sender.replaceTrack(liveTrack('video')), { name: 'InvalidStateError' });
  assert.equal(receiveOnly.sender.track, null);
  assert.equal(receiveOnly.direction, 'stopped');
  assert.throws(() => { working.sender.transform = null; }, { name: 'InvalidStateError' });
  assert.ok(working.sender.transform);
});

test('Full stops an existing sender that was created while Off', () => {
  const { e2ee, pc } = load({ full: false });
  const audio = pc.addTransceiver(liveTrack('audio'));
  assert.equal(e2ee.status().blocked, 0);
  e2ee.setActive(true);
  assert.equal(audio.direction, 'stopped');
  assert.equal(e2ee.status().blocked, 1);
  assert.equal(e2ee.status().senders, 0);
});

test('a rejected worker pipeline blocks its sender while other senders stay protected', () => {
  const { e2ee, pc, worker } = load();
  const first = pc.addTransceiver(liveTrack('audio'));
  const second = pc.addTransceiver(liveTrack('audio'));
  worker().onmessage({ data: { failedSender: 0 } });
  assert.equal(first.direction, 'stopped');
  assert.equal(second.direction, 'sendrecv');
  assert.equal(e2ee.status().senders, 1);
  assert.equal(e2ee.status().blocked, 1);
  worker().onerror();
  assert.equal(second.direction, 'stopped');
  assert.equal(e2ee.status().senders, 0);
  assert.equal(e2ee.status().blocked, 2);
});
