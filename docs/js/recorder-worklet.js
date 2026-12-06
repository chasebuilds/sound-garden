// Runs on the audio thread. Copies the master output into preallocated
// buffers, reports progress a few times a second, and hands the buffers back
// (transferred, not copied) when they are full.

class GardenRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffers = null;
    this.at = 0;
    this.port.onmessage = (e) => {
      if (e.data.type === 'start') {
        this.frames = e.data.frames;
        this.buffers = [new Float32Array(this.frames), new Float32Array(this.frames)];
        this.at = 0;
        this.nextReport = 0;
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (this.buffers && input && input.length) {
      const n = Math.min(input[0].length, this.frames - this.at);
      for (let c = 0; c < 2; c++) this.buffers[c].set(input[Math.min(c, input.length - 1)].subarray(0, n), this.at);
      this.at += n;
      if (this.at >= this.nextReport) {
        this.port.postMessage({ type: 'progress', frames: this.at });
        this.nextReport += sampleRate / 4;
      }
      if (this.at >= this.frames) {
        const channels = this.buffers;
        this.buffers = null;
        this.port.postMessage({ type: 'done', channels }, channels.map((b) => b.buffer));
        return false;
      }
    }
    return true;
  }
}

registerProcessor('garden-recorder', GardenRecorder);
