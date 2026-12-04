class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.step = sampleRate / this.targetRate;
    this.pending = new Float32Array(0);
    this.position = 0;
    this.inputSquares = 0;
    this.inputSamples = 0;
    this.outputSquares = 0;
    this.outputSamples = 0;
    this.port.onmessage = (event) => {
      if (event.data?.type === "flush") {
        this.pending = new Float32Array(0);
        this.position = 0;
        this.inputSquares = 0;
        this.inputSamples = 0;
        this.outputSquares = 0;
        this.outputSamples = 0;
        this.port.postMessage({ type: "flushed" });
      }
    };
  }

  process(inputs, outputs) {
    const output = outputs[0];
    for (const channel of output) channel.fill(0);

    const inputChannels = inputs[0];
    if (!inputChannels?.length) return true;
    const mono = new Float32Array(inputChannels[0].length);
    for (let channel = 0; channel < inputChannels.length; channel += 1) {
      const samples = inputChannels[channel];
      for (let index = 0; index < samples.length; index += 1)
        mono[index] += samples[index] / inputChannels.length;
    }
    for (const sample of mono) this.inputSquares += sample * sample;
    this.inputSamples += mono.length;

    const combined = new Float32Array(this.pending.length + mono.length);
    combined.set(this.pending);
    combined.set(mono, this.pending.length);
    const samplesOut = [];
    while (this.position + 1 < combined.length) {
      const left = Math.floor(this.position);
      const fraction = this.position - left;
      samplesOut.push(
        combined[left] * (1 - fraction) + combined[left + 1] * fraction,
      );
      this.position += this.step;
    }
    const consumed = Math.min(Math.floor(this.position), combined.length);
    this.position -= consumed;
    this.pending = combined.slice(consumed);

    if (samplesOut.length) {
      const pcm = new Int16Array(samplesOut.length);
      for (let index = 0; index < samplesOut.length; index += 1) {
        const sample = Math.max(-1, Math.min(1, samplesOut[index]));
        pcm[index] = sample < 0 ? sample * 32768 : sample * 32767;
        this.outputSquares += sample * sample;
      }
      this.outputSamples += samplesOut.length;
      this.port.postMessage({ type: "pcm", pcm: pcm.buffer }, [pcm.buffer]);
    }
    if (this.inputSamples >= this.targetRate / 10) {
      this.port.postMessage({
        type: "level",
        inputRms: Math.sqrt(this.inputSquares / this.inputSamples),
        outputRms: this.outputSamples
          ? Math.sqrt(this.outputSquares / this.outputSamples)
          : 0,
      });
      this.inputSquares = 0;
      this.inputSamples = 0;
      this.outputSquares = 0;
      this.outputSamples = 0;
    }
    return true;
  }
}

registerProcessor("pcm-capture", PcmCaptureProcessor);
