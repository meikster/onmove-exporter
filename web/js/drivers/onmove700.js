/**
 * Driver for Decathlon ONmove 700 (GlobalSat GH-675 / platform GH-505).
 *
 * Also works with: ONmove 500, Keymaze 500/700, Kalenji 300/700,
 * GlobalSat GH-615/625 — all share the same Kalenji binary protocol.
 *
 * To add a new watch driver, copy this file and implement the same
 * exported interface: { id, name, filters, baudRate, ...methods }.
 */

const CMD = {
  GET_SESSIONS: 0x78,
  GET_SESSION_HDR: 0x80,
  GET_SESSION_NEXT: 0x81,
  GET_INFO: 0x85,
  ACK_END: 0x8a,
  GET_PLATFORM: 0xbf,
};

const RECORD_SIZE = 24;
const POINT_SIZE = 20;

const LANGUAGES = {
  0: "EN", 1: "FR", 2: "ES", 3: "IT", 4: "DE", 5: "NL", 6: "PT",
};

const textDecoder = new TextDecoder("ascii");

function decodeString(data, start, end) {
  return textDecoder.decode(data.subarray(start, end)).replace(/\0+$/, "");
}

export const onmove700 = {
  id: "onmove700",
  name: "Decathlon ONmove 700 (GH-675)",
  filters: [{ usbVendorId: 0x0483, usbProductId: 0x5740 }],
  baudRate: 57600,

  async getDeviceInfo(protocol) {
    await protocol.sendCommand(CMD.GET_INFO);
    const { data } = await protocol.readResponse();

    if (data.length < 86) {
      return { name: decodeString(data, 0, 12), raw: data };
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const fwRaw = view.getUint16(22, true);
    const year = view.getUint16(24, true);

    return {
      name: decodeString(data, 0, 22),
      firmware: (fwRaw / 100).toFixed(2),
      watchDate: formatDate(year, data[26], data[27], data[28], data[29], data[30]),
      user: decodeString(data, 31, 44),
      gender: data[45] === 0 ? "M" : "F",
      weight: data[46],
      height: data[47],
      birthYear: view.getUint16(48, true),
      hrMin: data[52],
      hrMax: data[53],
      language: LANGUAGES[data[60]] ?? `?${data[60]}`,
      raw: data,
    };
  },

  async getPlatform(protocol) {
    await protocol.sendCommand(CMD.GET_PLATFORM);
    const { data } = await protocol.readResponse();
    return decodeString(data, 0, data.length);
  },

  async listSessions(protocol) {
    await protocol.sendCommand(CMD.GET_SESSIONS);
    const { data } = await protocol.readResponse();

    const sessions = [];
    const count = Math.floor(data.length / RECORD_SIZE);

    for (let i = 0; i < count; i++) {
      const rec = data.subarray(i * RECORD_SIZE, (i + 1) * RECORD_SIZE);
      const year = 2000 + rec[0];
      const month = rec[1], day = rec[2];
      const hour = rec[3], minute = rec[4], sec = rec[5];

      if (year < 2010 || year > 2030) continue;
      if (month < 1 || month > 12 || day < 1 || day > 31) continue;

      const nbPoints = rec[6] | (rec[7] << 8);
      const durationRaw = (rec[8] | (rec[9] << 8) | (rec[10] << 16) | (rec[11] << 24)) >>> 0;
      const distance = (rec[12] | (rec[13] << 8) | (rec[14] << 16) | (rec[15] << 24)) >>> 0;
      const nbLaps = rec[16] | (rec[17] << 8);
      const num = rec[18] | (rec[19] << 8);

      sessions.push({
        num,
        date: new Date(year, month - 1, day, hour, minute, sec),
        nbPoints,
        duration: durationRaw / 10,
        distance,
        nbLaps,
      });
    }

    return sessions;
  },

  async downloadSession(protocol, session, onProgress) {
    const params = new Uint8Array(4);
    params[0] = 1;
    params[1] = 0;
    params[2] = session.num & 0xff;
    params[3] = (session.num >> 8) & 0xff;

    await protocol.sendCommand(CMD.GET_SESSION_HDR, params);

    const blocks = [];
    const moreFrame = protocol.buildRequest(CMD.GET_SESSION_NEXT);

    while (true) {
      let response;
      try {
        response = await protocol.readResponse(10000);
      } catch {
        break;
      }

      if (response.cmd === CMD.ACK_END) break;

      blocks.push(response.data);
      if (onProgress) onProgress(blocks.length);

      await protocol.sendRaw(moreFrame);
    }

    return blocks;
  },

  parsePoints(blocks, session) {
    const points = [];
    let currentTime = Math.floor(session.date.getTime() / 1000);
    let cumulTenth = 0;

    const gpsBlocks = blocks.slice(2);

    for (const block of gpsBlocks) {
      if (block.length < 44) continue;

      const dataStart = 24;
      const nPoints = Math.floor((block.length - dataStart) / POINT_SIZE);
      const view = new DataView(block.buffer, block.byteOffset, block.byteLength);

      for (let i = 0; i < nPoints; i++) {
        const off = dataStart + i * POINT_SIZE;
        if (off + POINT_SIZE > block.length) break;

        const latRaw = view.getInt32(off, true);
        const lonRaw = view.getInt32(off + 4, true);

        if (latRaw === 0x0fffffff || lonRaw === 0x0fffffff) continue;

        const lat = latRaw / 1e6;
        const lon = lonRaw / 1e6;

        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
        if (lat === 0 && lon === 0) continue;

        const alt = view.getInt16(off + 8, true);
        const speed = view.getUint16(off + 10, true) / 100;
        const hr = block[off + 12];
        const timeDelta = block[off + 16];

        cumulTenth += timeDelta;
        currentTime += Math.floor(cumulTenth / 10);
        cumulTenth %= 10;

        points.push({
          lat,
          lon,
          alt,
          speed,
          hr: hr > 0 && hr < 250 ? hr : null,
          time: new Date(currentTime * 1000),
        });
      }
    }

    return points;
  },
};

function formatDate(y, mo, d, h, mi, s) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${y}-${pad(mo)}-${pad(d)} ${pad(h)}:${pad(mi)}:${pad(s)}`;
}
