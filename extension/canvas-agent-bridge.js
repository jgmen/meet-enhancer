// A private route within one tab. The Meet page and the room transport do not participate.
function connectCanvasAgent(canvas, assistant, isOpen) {
  let canvasPort;
  const pending = new Map();
  const valid = (sender, frame, entry) => sender?.id === chrome.runtime.id && frame.src &&
    sender.url === frame.src && sender.url.startsWith(chrome.runtime.getURL('canvas/' + entry + '.html?'));
  function onConnect(port) {
    if (port.name !== 'canvas-agent') return;
    if (!valid(port.sender, canvas, 'meet')) { port.disconnect(); return; }
    canvasPort?.disconnect();
    canvasPort = port;
    port.onMessage.addListener(({ id, reply }) => pending.get(id)?.finish(reply));
    port.onDisconnect.addListener(() => {
      if (canvasPort === port) canvasPort = null;
      for (const call of pending.values()) {
        if (call.port === port) call.finish({ ok: false, error: 'Canvas disconnected. Check the page before retrying.' });
      }
    });
  }
  function onRequest(message, sender, respond) {
    if (message?.type !== 'canvas-agent' || !valid(sender, assistant, 'assistant')) return;
    if (!canvasPort || !isOpen()) { respond({ ok: false, error: 'Open the Canvas in this Meet tab.' }); return; }
    const id = crypto.randomUUID();
    const finish = (reply) => { clearTimeout(timer); pending.delete(id); respond(reply); };
    const timer = setTimeout(() => finish({ ok: false, error: 'Canvas timed out. Check the page before retrying.' }), 12000);
    pending.set(id, { port: canvasPort, finish });
    try { canvasPort.postMessage({ id, request: message.request, instance: message.instance }); }
    catch { finish({ ok: false, error: 'Canvas disconnected.' }); }
    return true;
  }
  chrome.runtime.onConnect.addListener(onConnect);
  chrome.runtime.onMessage.addListener(onRequest);
  return () => {
    chrome.runtime.onConnect.removeListener(onConnect);
    chrome.runtime.onMessage.removeListener(onRequest);
    canvasPort?.disconnect();
  };
}
