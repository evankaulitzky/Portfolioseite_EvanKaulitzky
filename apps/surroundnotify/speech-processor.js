// Feed the decoder about 100 ms of mono audio at a time, without speaker output.
class SpeechInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(Math.round(sampleRate / 10));
    this.used = 0;
  }

  process(inputs) {
    const channel = inputs[0][0];
    if (!channel) return true;
    for (const sample of channel) {
      this.samples[this.used++] = sample;
      if (this.used === this.samples.length) {
        this.port.postMessage(this.samples);
        this.used = 0;
      }
    }
    return true;
  }
}

registerProcessor('speech-input', SpeechInput);
