/**
 * Kalenji / GlobalSat binary serial protocol.
 *
 * Frame format:
 *   Request:  0x02 | length (2 bytes BE, includes command) | command | params | checksum
 *   Response: command | length (2 bytes BE) | data | checksum
 *
 * Checksum = XOR of all bytes between start-byte and checksum (exclusive).
 *
 * This protocol is shared by all GlobalSat-based watches:
 * GH-615, GH-625, GH-675, Keymaze 500/700, ONmove 500/700, etc.
 */

export class KalenjiProtocol {
  #transport;

  constructor(transport) {
    this.#transport = transport;
  }

  get transport() {
    return this.#transport;
  }

  /** XOR checksum over a byte array. */
  static checksum(data) {
    let cksum = 0;
    for (const b of data) cksum ^= b;
    return cksum;
  }

  /** Build a request frame (without sending it). */
  buildRequest(command, params = new Uint8Array(0)) {
    const payloadLen = 1 + params.length;
    const frame = new Uint8Array(4 + params.length + 1);
    frame[0] = 0x02;
    frame[1] = (payloadLen >> 8) & 0xff;
    frame[2] = payloadLen & 0xff;
    frame[3] = command;
    frame.set(params, 4);
    frame[frame.length - 1] = KalenjiProtocol.checksum(
      frame.subarray(1, frame.length - 1)
    );
    return frame;
  }

  /** Drain buffered data, then send a command. */
  async sendCommand(command, params = new Uint8Array(0)) {
    console.log(`[protocol] sendCommand 0x${command.toString(16)}, ${params.length} param bytes`);
    this.#transport.drain();
    await this.#transport.write(this.buildRequest(command, params));
  }

  /** Send raw bytes without draining (for continuation frames). */
  async sendRaw(data) {
    await this.#transport.write(data);
  }

  /** Read one response frame from the watch. */
  async readResponse(timeoutMs = 5000) {
    const header = await this.#transport.readBytes(3, timeoutMs);
    const cmd = header[0];
    const len = (header[1] << 8) | header[2];
    console.log(`[protocol] response cmd=0x${cmd.toString(16)}, len=${len}`);
    const data =
      len > 0
        ? await this.#transport.readBytes(len, timeoutMs)
        : new Uint8Array(0);
    await this.#transport.readBytes(1, timeoutMs); // checksum
    return { cmd, data };
  }
}
