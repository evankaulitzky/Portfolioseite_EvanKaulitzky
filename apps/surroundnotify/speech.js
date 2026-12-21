// The microphone and the level meter run independently of the local speech model.
let modelPromise;
let cancelLoad;
let engineAttempt = 0;

function loadModel(onProgress) {
  if (modelPromise) return modelPromise;
  modelPromise = new Promise((resolve, reject) => {
    let model;
    function progress({ detail }) {
      if (cancelLoad === fail) onProgress(detail.percent);
    }
    cancelLoad = fail;

    function fail() {
      if (cancelLoad !== fail) return;
      model?.worker.terminate();
      cancelLoad = null;
      modelPromise = null;
      reject(new Error('Sprachmodell konnte nicht geladen werden.'));
    }

    // Retry a failed or stalled module request with a fresh URL.
    const engine = window.Vosk ? Promise.resolve() : import('./vendor/vosk.js?v=mic4&try=' + engineAttempt++);
    engine.then(() => {
      if (cancelLoad !== fail) return;
      const url = new URL('./vendor/vosk-model-small-de-0.15.tar.gz', import.meta.url);
      model = new window.Vosk.Model(url.href, -1);
      model.addEventListener('download', progress);
      model.addEventListener('error', fail);
      model.worker.addEventListener('error', fail);
      model.on('load', ({ result }) => {
        if (cancelLoad !== fail) return;
        if (!result) return fail();
        cancelLoad = null;
        model.removeEventListener('download', progress);
        model.removeEventListener('error', fail);
        model.worker.removeEventListener('error', fail);
        resolve(model);
      });
    }).catch(fail);
  });
  return modelPromise;
}

// Feed mono samples through an actively rendered graph. Both processors leave
// their output buffer silent, so microphone sound never plays through the speakers.
function capture(source, onSamples, onError) {
  const context = source.context;
  let node;
  let stopped = false;
  let watchdog;

  function disconnect() {
    clearTimeout(watchdog);
    if (!node) return;
    if (node.port) {
      node.port.onmessage = null;
      node.port.close();
      node.onprocessorerror = null;
    } else {
      node.onaudioprocess = null;
    }
    source.disconnect(node);
    node.disconnect();
    node = null;
  }

  function fallback() {
    if (stopped || node?.onaudioprocess) return;
    disconnect();
    try {
      // Older WebKit versions or webviews may lack a working AudioWorklet.
      node = context.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = event => onSamples(event.inputBuffer.getChannelData(0).slice());
      source.connect(node);
      node.connect(context.destination);
    } catch (error) {
      onError(error);
    }
  }

  async function connect() {
    if (!context.audioWorklet || !window.AudioWorkletNode) return fallback();
    try {
      await context.audioWorklet.addModule(new URL('./speech-processor.js', import.meta.url));
      if (stopped || node) return;
      node = new AudioWorkletNode(context, 'speech-input', {
        channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
      });
      node.onprocessorerror = fallback;
      node.port.onmessage = ({ data }) => {
        clearTimeout(watchdog);
        onSamples(data);
      };
      source.connect(node);
      node.connect(context.destination);
    } catch {
      fallback();
    }
  }
  watchdog = setTimeout(fallback, 2500);
  connect();
  return () => {
    stopped = true;
    disconnect();
  };
}

export function connectSpeech(source, onText, onReady, onError, onProgress) {
  const rate = source.context.sampleRate;
  let stopped = false;
  let recognizer;
  let model;
  let ready = false;
  let previous = '';
  let queued = 0;
  const pending = [];

  function failed() {
    if (stopped) return;
    if (model) {
      modelPromise = null;
      model.worker.terminate();
    }
    onError();
  }

  function send(samples) {
    if (stopped) return;
    if (recognizer) {
      try { recognizer.acceptWaveformFloat(samples, rate); }
      catch { failed(); }
      return;
    }
    // Keep at most 15 seconds of speech in RAM while loading. Never persist audio.
    pending.push(samples);
    queued += samples.length;
    while (queued > 15 * rate) queued -= pending.shift().length;
  }

  const disconnect = capture(source, send, () => queueMicrotask(failed));
  // Even silence yields a decoder response. Creating the worker alone doesn't
  // confirm that WebKit is actually delivering audio to the recognizer.
  function confirmAudio() {
    if (stopped || ready) return;
    ready = true;
    onReady();
  }

  loadModel(onProgress).then(loaded => {
    if (stopped) return;
    model = loaded;
    model.addEventListener('error', failed);
    model.worker.addEventListener('error', failed);
    recognizer = new model.KaldiRecognizer(rate);
    recognizer.on('partialresult', ({ result }) => {
      confirmAudio();
      const text = result.partial.trim();
      if (!stopped && text !== previous) onText(text, false);
      previous = text;
    });
    recognizer.on('result', ({ result }) => {
      confirmAudio();
      previous = '';
      if (!stopped) onText(result.text.trim(), true);
    });
    recognizer.on('error', failed);
    onProgress(100);
    pending.forEach(send);
    pending.length = 0;
  }).catch(failed);

  return () => {
    stopped = true;
    disconnect();
    pending.length = 0;
    cancelLoad?.();
    model?.removeEventListener('error', failed);
    model?.worker.removeEventListener('error', failed);
    recognizer?.remove();
  };
}
