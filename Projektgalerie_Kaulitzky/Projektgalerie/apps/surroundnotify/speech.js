import './vendor/vosk.js';

// Keep one model for the gallery window, but give each session a fresh decoder.
let modelPromise;

export function loadModel() {
  if (!modelPromise) {
    modelPromise = new Promise((resolve, reject) => {
      const url = new URL('./vendor/vosk-model-small-de-0.15.tar.gz', import.meta.url);
      const model = new window.Vosk.Model(url.href, -1);
      const timeout = setTimeout(fail, 60000);

      function fail() {
        clearTimeout(timeout);
        model.worker.terminate();
        modelPromise = null;
        reject(new Error('Sprachmodell konnte nicht geladen werden.'));
      }

      model.on('error', fail);
      model.worker.addEventListener('error', fail, { once: true });
      model.on('load', ({ result }) => {
        if (!result) return fail();
        clearTimeout(timeout);
        resolve(model);
      });
    }).catch(error => {
      modelPromise = null;
      throw error;
    });
  }
  return modelPromise;
}

export async function connectSpeech(source, model, onText, onError) {
  const context = source.context;
  await context.audioWorklet.addModule(new URL('./speech-processor.js', import.meta.url));
  const node = new AudioWorkletNode(context, 'speech-input', {
    numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit',
  });
  const recognizer = new model.KaldiRecognizer(context.sampleRate);
  let previous = '';
  recognizer.on('partialresult', ({ result }) => {
    const text = result.partial.trim();
    if (text !== previous) onText(text, false);
    previous = text;
  });
  recognizer.on('result', ({ result }) => {
    previous = '';
    onText(result.text.trim(), true);
  });
  recognizer.on('error', onError);
  model.addEventListener('error', onError);
  model.worker.addEventListener('error', onError);
  node.onprocessorerror = onError;
  node.port.onmessage = ({ data }) => recognizer.acceptWaveformFloat(data, context.sampleRate);
  source.connect(node);

  return () => {
    model.removeEventListener('error', onError);
    model.worker.removeEventListener('error', onError);
    source.disconnect(node);
    node.port.close();
    recognizer.remove();
  };
}
