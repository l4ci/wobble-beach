// Plain JS, loaded by tests/visual/serve.mjs before any page script (#987).
// WebKit has no switch to mute a browser, so every connection to an AudioDestinationNode goes
// through one zero-gain node per context. The graph still runs; only the speaker gets silence.
(() => {
  if (!window.AudioNode || !window.AudioDestinationNode) return;
  const connect = AudioNode.prototype.connect;
  const silent = new WeakMap();
  window.__silencedOutputs = 0;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (!(dest instanceof AudioDestinationNode)) return connect.call(this, dest, ...rest);
    let gate = silent.get(this.context);
    if (!gate) {
      gate = this.context.createGain();
      gate.gain.value = 0;
      connect.call(gate, dest);
      silent.set(this.context, gate);
    }
    window.__silencedOutputs++;
    connect.call(this, gate, ...rest);
    return dest;
  };
})();
