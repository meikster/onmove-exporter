/**
 * WebSerial transport layer.
 *
 * Wraps the browser WebSerial API into a simple buffered read/write
 * interface that protocol implementations can consume.
 */

export class SerialTransport {
  #port = null;
  #reader = null;
  #writer = null;
  #buffer = new Uint8Array(0);

  /** The underlying SerialPort (for driver identification via getInfo()). */
  get port() {
    return this.#port;
  }

  /** Open a serial port selected by the user. */
  async connect(filters, { baudRate = 57600 } = {}) {
    console.log("[transport] requesting port…");
    this.#port = await navigator.serial.requestPort({ filters });

    const info = this.#port.getInfo();
    console.log("[transport] selected port:", info);

    console.log("[transport] opening at", baudRate, "baud…");
    await this.#port.open({ baudRate });

    // Don't touch DTR/RTS — let the OS defaults handle it.
    // On Linux, opening the tty sets DTR high automatically (kernel cdc_acm).
    // Explicitly setting DTR=true via setSignals causes some STM32 to reset.
    await new Promise((r) => setTimeout(r, 500));
    console.log("[transport] waiting done, reading signals…");
    try {
      const signals = await this.#port.getSignals();
      console.log("[transport] signals:", JSON.stringify(signals));
    } catch (e) {
      console.warn("[transport] getSignals not supported:", e.message);
    }

    this.#reader = this.#port.readable.getReader();
    this.#writer = this.#port.writable.getWriter();
    this.drain();
    console.log("[transport] connected");
  }

  async disconnect() {
    try {
      if (this.#reader) { await this.#reader.cancel(); this.#reader.releaseLock(); }
      if (this.#writer) { this.#writer.releaseLock(); }
      if (this.#port) { await this.#port.close(); }
    } catch { /* best effort */ }
    this.#port = null;
    this.#reader = null;
    this.#writer = null;
    this.#buffer = new Uint8Array(0);
  }

  get connected() {
    return this.#port !== null;
  }

  /** Write raw bytes to the port. */
  async write(data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    console.log("[transport] TX", bytes.length, "bytes:", hex(bytes));
    await this.#writer.write(bytes);
  }

  /**
   * Read exactly `count` bytes, buffering internally.
   * Throws on timeout or stream close.
   */
  async readBytes(count, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;

    while (this.#buffer.length < count) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("Read timeout");

      const result = await Promise.race([
        this.#reader.read(),
        new Promise((resolve) =>
          setTimeout(() => resolve({ timeout: true }), remaining)
        ),
      ]);

      if (result.timeout) {
        console.warn("[transport] read timeout, buffer has", this.#buffer.length, "/", count, "bytes");
        throw new Error("Read timeout");
      }
      if (result.done) throw new Error("Stream closed");
      console.log("[transport] RX", result.value.length, "bytes:", hex(result.value));
      this.#appendBuffer(result.value);
    }

    return this.#consumeBuffer(count);
  }

  /** Discard any buffered data. */
  drain() {
    this.#buffer = new Uint8Array(0);
  }

  #appendBuffer(chunk) {
    const merged = new Uint8Array(this.#buffer.length + chunk.length);
    merged.set(this.#buffer);
    merged.set(chunk, this.#buffer.length);
    this.#buffer = merged;
  }

  #consumeBuffer(count) {
    const result = this.#buffer.slice(0, count);
    this.#buffer = this.#buffer.slice(count);
    return result;
  }
}

function hex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(" ");
}
