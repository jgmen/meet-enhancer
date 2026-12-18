// Browser and encoded-file regression test. The three sources are synthetic.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

const extension = path.resolve(__dirname, '../../extension');

function decode(file) {
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '8000', '-f', 'f32le', 'pipe:1']);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
}

function amplitude(pcm, start, frequency) {
  const startSample = Math.floor(start * 8000), length = 400, windows = 8;
  assert(pcm.length >= startSample + length * windows);
  let total = 0;
  for (let window = 0; window < windows; window++) {
    let re = 0, im = 0;
    for (let i = 0; i < length; i++) {
      const angle = i * Math.PI * 2 * frequency / 8000;
      const sample = pcm[startSample + window * length + i];
      re += sample * Math.cos(angle);
      im += sample * Math.sin(angle);
    }
    total += 2 * Math.hypot(re, im) / length;
  }
  return total / windows;
}

async function main() {
  const directory = await mkdtemp(path.join(tmpdir(), 'meet-audio-streams-'));
  let browser;
  try {
    browser = await chromium.launchPersistentContext(path.join(directory, 'profile'), {
      executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
      args: [
        '--autoplay-policy=no-user-gesture-required',
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    });
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    await worker.evaluate(() => chrome.storage.local.set({ meetRoomServer: '' }));
    const page = await browser.newPage();
    page.on('pageerror', (error) => console.error(error));
    page.on('console', (msg) => { if (msg.type() === 'warning') console.error(msg.text()); });
    const decoder = `
          class Decoder extends AudioWorkletProcessor {
            constructor() {
              super();
              this.mask = 0;
              this.port.onmessage = ({ data }) => {
                if (data.type === 1) {
                  this.mask = data.mask;
                  this.port.postMessage({ type: 6, sources: data.sources });
                }
              };
            }
            process(_, outputs) {
              for (let output = 0; output < outputs.length; output++) {
                for (const channel of outputs[output]) for (let i = 0; i < channel.length; i++) {
                  channel[i] = this.mask & (1 << output)
                    ? 0.15 * Math.sin(2 * Math.PI * (output ? 760 : 440) * (currentFrame + i) / sampleRate) : 0;
                }
              }
              return true;
            }
          }
          registerProcessor('fixture-decoder', Decoder);
        `;
    const shell = await readFile(path.join(__dirname, 'meet-shell-fixture.html'), 'utf8');
    await page.route('https://meet.google.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: `
        ${shell}
        <div data-participant-id="local"><i>frame_person</i></div>
        <div data-participant-id="a">First remote<span jsname="QgSmzd"></span></div>
        <div data-participant-id="b">Second remote<span jsname="QgSmzd"></span></div>
      ` }));
    await page.goto('https://meet.google.com/abc-defg-hij');
    await page.getByRole('button', { name: 'Meeting tools' }).click();
    await page.getByRole('button', { name: /Record with Meet Enhancer/ }).click();
    const hostOption = page.getByRole('radio', { name: 'Host', exact: true });
    const streamsOption = page.getByRole('radio', { name: 'Separated streams (experimental)', exact: true });
    assert(await hostOption.isChecked());
    await streamsOption.check();
    assert(!(await hostOption.isChecked()));
    await hostOption.check();
    const loaded = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://meet.google.com/abc-defg-hij' });
      const [response] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => chrome.runtime.sendMessage({ type: 'MEET_RECORDER_LOAD' }),
      });
      return response.result;
    });
    assert.equal(loaded.ok, true);
    const result = await page.evaluate(async (decoder) => {
      const ctx = new AudioContext({ sampleRate: 48000 });
      const workletUrl = URL.createObjectURL(new Blob([decoder], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(workletUrl);
      URL.revokeObjectURL(workletUrl);
      const node = new AudioWorkletNode(ctx, 'fixture-decoder', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2] });
      node.port.onmessage = () => {}; // The Meet controller starts its own port.
      const mix = ctx.createMediaStreamDestination();
      const mic = ctx.createMediaStreamDestination();
      const micTone = ctx.createOscillator();
      const micGain = ctx.createGain();
      micGain.gain.value = 0.1;
      micTone.frequency.value = 1200;
      micTone.connect(micGain).connect(mic);
      micTone.start();
      const native = ctx.createMediaStreamDestination();
      // A receiver with real audio is present. NetEq must take precedence.
      micGain.connect(native);
      window.__meetEnhancerMedia = {
        receivers: () => [{ object: {
          getSynchronizationSources: () => [{ source: 901 }],
          getContributingSources: () => [{ source: 902, timestamp: performance.now() }],
        }, track: native.stream.getAudioTracks()[0] }],
        senders: () => [{ track: mic.stream.getAudioTracks()[0] }],
      };
      navigator.mediaDevices.__meetEnhancerHook = {
        original: ({ audio }) => audio ? new MediaStream(mix.stream.getAudioTracks().map((track) => track.clone())) : new MediaStream(),
      };
      const routes = [0, 1].map((index) => {
        const sink = ctx.createMediaStreamDestination();
        const gain = ctx.createGain();
        gain.connect(ctx.destination);
        node.connect(gain, index);
        node.connect(sink, index);
        node.connect(mix, index);
        return { sink, gain };
      });
      function assign(index, ssrc) {
        const { port1, port2 } = new MessageChannel();
        node.port.postMessage({ type: 0, outputIndex: index, ssrc, codecs: [], workerMessagePort: port1 }, [port1]);
        port2.close();
      }
      assign(0, 101);
      assign(1, 102);
      await ctx.resume();

      let seq = 0;
      function command(cmd, options) {
        const id = 'fixture-' + ++seq;
        return new Promise((resolve, reject) => {
          function reply({ data }) {
            if (data?.type !== 'reply' || data.id !== id) return;
            removeEventListener('message', reply);
            if (data.ok) resolve(data);
            else reject(new Error(data.error));
          }
          addEventListener('message', reply);
          postMessage({ __meetEnhancerRec: 'command', id, cmd, options }, location.origin);
        });
      }
      const tiles = ['a', 'b'].map((id) => document.querySelector(`[data-participant-id="${id}"] span`));
      const sleep = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
      async function phase(mask, duration, ssrc = 101, extra = false) {
        function signal() {
          const timestamp = performance.now();
          const sources = new Map([
            [ssrc, mask & 1 ? [{ source: 201, timestamp }] : []],
            [102, mask & 2 ? [{ source: 202, timestamp }] : []],
          ]);
          if (extra) sources.get(ssrc).push({ source: 203, timestamp });
          node.port.postMessage({ type: 1, mask, sources });
          tiles.forEach((tile, index) => { if (mask & (1 << index)) tile.classList.toggle('talking'); });
        }
        signal();
        const timer = setInterval(signal, 50);
        await sleep(duration);
        clearInterval(timer);
      }
      await command('start', { video: false, audioProvider: 'streams' });
      await phase(1, 1400);
      await phase(2, 1400);
      await phase(3, 1400);
      await phase(0, 400);
      node.disconnect(routes[0].sink, 0);
      node.disconnect(routes[0].gain, 0);
      assign(0, 103);
      node.connect(routes[0].gain, 0);
      node.connect(routes[0].sink, 0);
      await phase(1, 1100, 103);
      await phase(1, 400, 103, true);
      // The first participant keeps talking and shares the screen with sound, twice. Meet gives each
      // presentation a new participant and its sound a new CSRC, here in the second voice's stream.
      async function share(id, csrc, duration) {
        const tile = document.createElement('div');
        tile.dataset.participantId = id;
        tile.innerHTML = '<i>volume_up</i><i>more_vert</i><span jsname="QgSmzd"></span>';
        document.body.append(tile);
        const signal = () => {
          const timestamp = performance.now();
          node.port.postMessage({ type: 1, mask: 3, sources: new Map([[103, [{ source: 42, timestamp }, { source: 201, timestamp }]], [102, [{ source: csrc, timestamp }]]]) });
          for (const indicator of [tiles[0], tile.lastChild]) indicator.classList.toggle('talking');
        };
        signal();
        const timer = setInterval(signal, 50);
        await sleep(duration);
        clearInterval(timer);
        tile.remove();
      }
      await share('presentation-1', 301, 1700);
      await phase(0, 300, 103);
      await share('presentation-2', 302, 1700);
      const main = await command('stop');

      // The default Host provider writes the three tones into one audio track.
      await command('start', { video: false });
      await phase(3, 1250, 103);
      const host = await command('stop');

      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 90;
      const pixels = canvas.getContext('2d');
      const draw = setInterval(() => {
        pixels.fillStyle = Math.floor(performance.now() / 80) % 2 ? '#247' : '#742';
        pixels.fillRect(0, 0, canvas.width, canvas.height);
      }, 50);
      navigator.mediaDevices.__meetEnhancerHook.original = () => new MediaStream([
        ...canvas.captureStream(20).getVideoTracks(),
        ...mix.stream.getAudioTracks().map((track) => track.clone()),
      ]);
      let hostVideo;
      try {
        await command('start', { audioProvider: 'host' });
        await phase(3, 1100, 103);
        hostVideo = await command('stop');
      } finally { clearInterval(draw); }

      // A later call without NetEq playback uses the native receiver.
      await ctx.close();
      const fallbackContext = new AudioContext();
      const fallbackSource = fallbackContext.createOscillator();
      const fallbackGain = fallbackContext.createGain();
      const fallbackTrack = fallbackContext.createMediaStreamDestination();
      fallbackSource.frequency.value = 920;
      fallbackGain.gain.value = 0.15;
      fallbackSource.connect(fallbackGain).connect(fallbackTrack);
      fallbackSource.start();
      await fallbackContext.resume();
      window.__meetEnhancerMedia.receivers = () => [{ object: {
        getSynchronizationSources: () => [{ source: 911 }],
        getContributingSources: () => [{ source: 912, timestamp: performance.now() }],
      }, track: fallbackTrack.stream.getAudioTracks()[0] }];
      window.__meetEnhancerMedia.senders = () => [];
      navigator.mediaDevices.__meetEnhancerHook.original = () => new MediaStream();
      let missingTabAudio;
      try { await command('start', { video: false, audioProvider: 'host' }); }
      catch (error) { missingTabAudio = error.message; }
      await command('start', { video: false, audioProvider: 'streams' });
      await sleep(1100);
      const fallback = await command('stop');
      await fallbackContext.close();
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('meet-enhancer-recordings');
      async function readFiles({ saved }) {
        const folder = await root.getDirectoryHandle(saved.folder);
        const files = {};
        for await (const [name, handle] of folder.entries()) files[name] = [...new Uint8Array(await (await handle.getFile()).arrayBuffer())];
        return { saved, files };
      }
      return { ...(await readFiles(main)), host: await readFiles(host), hostVideo: await readFiles(hostVideo), fallback: await readFiles(fallback), missingTabAudio };
    }, decoder);
    const report = JSON.parse(Buffer.from(result.files['Audio streams.json']));
    assert(!Object.keys(result.files).some((name) => name.startsWith('Meeting.')));
    assert.equal(result.saved.remoteFiles, 3, JSON.stringify(report)); // two people and the presentations
    assert.equal(report.pcmDrops, 0);
    assert.equal(report.events.filter(({ path }) => path === 'webrtc').length, 0);
    assert(report.events.some(({ status, participant }) => status === 'inferred' && participant === 'participant-1'));
    assert(report.events.some(({ ssrc, status, sources }) => ssrc === 103 && status === 'inferred' && sources[0]?.csrc === 201),
      'Known CSRC should retain its participant estimate after SSRC reassignment: ' + JSON.stringify(report.events));
    assert(report.events.some(({ ssrc, status }) => ssrc === 103 && status === 'multiple-contributors'));
    // Numbered as each voice is recognized, which two held voices can be in either order.
    assert.deepEqual(report.files.map(({ stream }) => stream).sort(), ['csrc-201', 'csrc-202', 'presentation']);
    assert.deepEqual(report.files.map(({ file }) => file.replace(/\.\w+$/, '')), ['Stream 1', 'Stream 2', 'Presentation']);
    if (process.env.SHOW_ORDER) console.log('order', report.files.map(({ stream }) => stream).join(' '));
    const voices = {};
    for (const { stream, file, writeError } of report.files) {
      assert.equal(writeError, false);
      const localFile = path.join(directory, file);
      await writeFile(localFile, Buffer.from(result.files[file]));
      voices[stream] = decode(localFile);
    }
    assert(report.events.filter(({ event }) => event === 'opened').every(({ path: route }) => route === 'neteq'));
    const a = voices['csrc-201'], b = voices['csrc-202'], presentation = voices.presentation;
    // One file per person: the first one's goes on after the stream change (5.1 s) and while sharing.
    for (const [pcm, at, present, absent] of [
      [a, 0.65, 440, 760], [b, 1.95, 760, 440], [a, 3.15, 440, 760], [b, 3.15, 760, 440], [a, 5.1, 440, 760],
      [a, 7, 440, 760], [a, 9, 440, 760], [presentation, 7, 760, 440], [presentation, 9, 760, 440],
    ]) {
      const observed = amplitude(pcm, at, present);
      assert(observed > 0.06, `Expected ${present} Hz at ${at}s, measured amplitude ${observed}`);
      assert(amplitude(pcm, at, absent) < 0.01, `Unexpected ${absent} Hz at ${at}s`);
      assert(amplitude(pcm, at, 1200) < 0.01, 'Local audio leaked into a remote voice');
    }
    assert(amplitude(b, 0.65, 760) < 0.01, 'B should be silent during A’s solo');
    assert(amplitude(a, 1.95, 440) < 0.01, 'A should be silent during B’s solo');
    for (const at of [7, 9]) assert(amplitude(b, at, 760) < 0.01, 'The sound of a shared screen is not B’s');
    const micFile = Object.keys(result.files).find((name) => name.startsWith('You (microphone).'));
    await writeFile(path.join(directory, micFile), Buffer.from(result.files[micFile]));
    const mic = decode(path.join(directory, micFile));
    assert(amplitude(mic, 3.15, 1200) > 0.06);
    assert(amplitude(mic, 3.15, 440) < 0.01 && amplitude(mic, 3.15, 760) < 0.01);
    assert.equal(result.missingTabAudio, 'tab-audio-required');
    const [hostFile, ...extra] = Object.keys(result.host.files);
    assert.match(hostFile, /^Meeting\.(m4a|ogg)$/);
    assert.deepEqual(extra, []);
    const hostPath = path.join(directory, hostFile);
    await writeFile(hostPath, Buffer.from(result.host.files[hostFile]));
    const hostTracks = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'json', hostPath]));
    assert.deepEqual(hostTracks.streams, [{ codec_type: 'audio' }]);
    const host = decode(hostPath);
    for (const frequency of [440, 760, 1200]) {
      const level = amplitude(host, 0.5, frequency);
      assert(level > 0.06, `Host mix is missing ${frequency} Hz, measured amplitude ${level}`);
    }
    const [videoFile, ...videoExtras] = Object.keys(result.hostVideo.files);
    assert.match(videoFile, /^Meeting\.(mp4|webm)$/);
    assert.deepEqual(videoExtras, []);
    const videoPath = path.join(directory, videoFile);
    await writeFile(videoPath, Buffer.from(result.hostVideo.files[videoFile]));
    const videoTracks = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'json', videoPath]));
    assert.deepEqual(videoTracks.streams.map(({ codec_type }) => codec_type).sort(), ['audio', 'video']);
    const fallbackReport = JSON.parse(Buffer.from(result.fallback.files['Audio streams.json']));
    assert.equal(result.fallback.saved.remoteFiles, 1, JSON.stringify(fallbackReport));
    assert(fallbackReport.events.some(({ event, path, ssrc }) => event === 'opened' && path === 'webrtc' && ssrc === 911));
    assert(fallbackReport.events.some(({ sources }) => sources?.some(({ csrc }) => csrc === 912)));
    const fallbackFile = path.join(directory, 'fallback-' + fallbackReport.files[0].file);
    await writeFile(fallbackFile, Buffer.from(result.fallback.files[fallbackReport.files[0].file]));
    assert(amplitude(decode(fallbackFile), 0.4, 920) > 0.06);
    console.log('Recording provider selector, single-track Host mix, separated PCM, and WebRTC fallback verified');
  } finally {
    await browser?.close();
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
