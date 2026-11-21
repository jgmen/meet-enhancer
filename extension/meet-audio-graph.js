/* MAIN world, document_start. Observe the NetEq playback graph and its stream
   assignments. Only the experimental recorder attaches an additional audio sink. */
(() => {
  'use strict';
  if (window.__meetEnhancerAudioGraph || !window.AudioWorkletNode) return;

  const audio = AudioNode.prototype;
  const connect = audio.connect, disconnect = audio.disconnect;
  const portDescriptor = Object.getOwnPropertyDescriptor(AudioWorkletNode.prototype, 'port');
  const post = MessagePort.prototype.postMessage;
  const ports = new WeakMap(), worklets = new WeakMap(), observed = new Set();
  const playbackGains = new WeakSet();
  let nextId = 0;

  function worklet(node) {
    let info = worklets.get(node);
    if (!info) {
      info = { node: new WeakRef(node), outputs: new Map(), assignments: new Map(), sources: new Map() };
      worklets.set(node, info);
      for (const ref of observed) if (!ref.deref()) observed.delete(ref);
      observed.add(new WeakRef(info));
    }
    return info;
  }

  function output(info, index) {
    if (!info.outputs.has(index)) info.outputs.set(index, { id: ++nextId, edges: new Map() });
    return info.outputs.get(index);
  }

  function isDecoderNode(node) {
    return node instanceof AudioWorkletNode && node.numberOfInputs === 0 && node.numberOfOutputs > 1;
  }

  audio.connect = function (...args) {
    const result = Reflect.apply(connect, this, args);
    const [to, index = 0] = args;
    if (this instanceof GainNode && to instanceof AudioDestinationNode) playbackGains.add(this);
    if (isDecoderNode(this) && (to instanceof MediaStreamAudioDestinationNode || to instanceof GainNode)) {
      output(worklet(this), index).edges.set(to, to instanceof GainNode ? 'gain' : 'stream');
    }
    return result;
  };

  audio.disconnect = function (...args) {
    const result = Reflect.apply(disconnect, this, args);
    const [to, index] = args;
    if (playbackGains.has(this) && (to === undefined || to === 0 || to instanceof AudioDestinationNode)) playbackGains.delete(this);
    const info = worklets.get(this);
    if (!info) return result;
    if (typeof to === 'number') info.outputs.delete(to);
    else if (to === undefined) info.outputs.clear();
    else for (const [i, route] of info.outputs) {
      if (index !== undefined && i !== index) continue;
      route.edges.delete(to);
      if (!route.edges.size) info.outputs.delete(i);
    }
    return result;
  };

  // The JS NetEq controller sends the SSRC and output index over the node's
  // port. Read the existing messages without touching the transferred stream.
  if (portDescriptor?.configurable && portDescriptor.get) {
    Object.defineProperty(AudioWorkletNode.prototype, 'port', {
      ...portDescriptor,
      get() {
        const port = portDescriptor.get.call(this);
        if (isDecoderNode(this)) ports.set(port, new WeakRef(this));
        return port;
      },
    });
    const listening = new WeakSet();
    MessagePort.prototype.postMessage = function (...args) {
      const result = Reflect.apply(post, this, args);
      const node = ports.get(this)?.deref();
      const msg = args[0];
      if (!node || msg?.type !== 0 || !Number.isInteger(msg.ssrc) || msg.ssrc < 0 || msg.ssrc > 0xffffffff ||
          !Number.isInteger(msg.outputIndex) || msg.outputIndex < 0 || msg.outputIndex >= node.numberOfOutputs ||
          !Array.isArray(msg.codecs) || !(msg.workerMessagePort instanceof MessagePort)) return result;
      const info = worklet(node);
      const previous = info.assignments.get(msg.outputIndex);
      if (previous !== msg.ssrc) {
        info.assignments.set(msg.outputIndex, msg.ssrc);
        output(info, msg.outputIndex).id = ++nextId;
        if (previous !== undefined) info.sources.delete(previous);
      }
      if (!listening.has(this)) {
        listening.add(this);
        this.addEventListener('message', ({ data }) => {
          if (data?.type !== 6 || !(data.sources instanceof Map)) return;
          const seenAt = performance.now();
          for (const [ssrc, sources] of data.sources) {
            if (!Array.isArray(sources)) continue;
            info.sources.set(ssrc, { seenAt, sources: sources.map(({ source, timestamp }) => ({ source, timestamp: Number(timestamp) })) });
          }
        });
      }
      return result;
    };
  }

  function outputs() {
    const found = [];
    for (const ref of observed) {
      const info = ref.deref(), node = info?.node.deref();
      if (!node || node.context.state === 'closed') { observed.delete(ref); continue; }
      for (const [index, route] of info.outputs) {
        const ssrc = info.assignments.get(index) ?? null;
        if (!isPlaybackRoute(route, ssrc)) continue;
        const id = route.id;
        found.push({
          key: `worklet-${id}`, node, index, ssrc,
          path: ssrc === null ? 'worklet-candidate' : 'neteq',
          metadata: () => info.sources.get(ssrc),
          isCurrent: () => info.outputs.get(index)?.id === id && isPlaybackRoute(route, ssrc),
        });
      }
    }
    return found;
  }

  function isPlaybackRoute(route, ssrc) {
    let stream = false, gain = false;
    for (const [to, type] of route.edges) {
      if (type === 'stream') stream = true;
      if (type === 'gain' && (ssrc !== null || playbackGains.has(to))) gain = true;
    }
    return stream && gain;
  }

  function tap({ node, index }) {
    const sink = node.context.createMediaStreamDestination();
    Reflect.apply(connect, node, [sink, index]);
    const track = sink.stream.getAudioTracks()[0];
    return {
      track,
      close() {
        try { Reflect.apply(disconnect, node, [sink, index]); } catch {}
        track.stop();
      },
    };
  }

  Object.defineProperty(window, '__meetEnhancerAudioGraph', { value: { outputs, tap } });
})();
