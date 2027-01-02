// Passes on what the mic hears, a piece at a time (see ui/handsfree.ts), until it's told to stop.
const PIECE = 2048;
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.piece = new Float32Array(PIECE);
    this.at = 0;
    this.on = true;
    this.port.onmessage = () => { this.on = false; };
  }
  process([[x]]) {
    if (x) for (const v of x) {
      this.piece[this.at++] = v;
      if (this.at < PIECE) continue;
      this.port.postMessage(this.piece, [this.piece.buffer]);
      this.piece = new Float32Array(PIECE);
      this.at = 0;
    }
    return this.on;
  }
}
registerProcessor('woodshed-mic', Mic);
