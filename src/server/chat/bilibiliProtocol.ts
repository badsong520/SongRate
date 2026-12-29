import { brotliDecompressSync, inflateSync } from "node:zlib";

export const HEADER_LEN = 16;
export const OP_HEARTBEAT = 2;
export const OP_HEARTBEAT_REPLY = 3;
export const OP_MESSAGE = 5;
export const OP_AUTH = 7;
export const OP_AUTH_REPLY = 8;

export interface BiliPacket {
  packetLen: number;
  headerLen: number;
  protocolVer: number;
  opcode: number;
  sequence: number;
  payload: Buffer;
}

export function encodePacket(opcode: number, payload: Buffer | string, protocolVer = 1): Buffer {
  const body = typeof payload === "string" ? Buffer.from(payload) : payload;
  const packet = Buffer.alloc(HEADER_LEN + body.length);
  packet.writeUInt32BE(packet.length, 0);
  packet.writeUInt16BE(HEADER_LEN, 4);
  packet.writeUInt16BE(protocolVer, 6);
  packet.writeUInt32BE(opcode, 8);
  packet.writeUInt32BE(1, 12);
  body.copy(packet, HEADER_LEN);
  return packet;
}

export function decodePackets(buffer: Buffer): BiliPacket[] {
  const packets: BiliPacket[] = [];
  let offset = 0;
  while (offset + HEADER_LEN <= buffer.length) {
    const packetLen = buffer.readUInt32BE(offset);
    if (packetLen < HEADER_LEN || offset + packetLen > buffer.length) break;
    const headerLen = buffer.readUInt16BE(offset + 4);
    const protocolVer = buffer.readUInt16BE(offset + 6);
    const opcode = buffer.readUInt32BE(offset + 8);
    const sequence = buffer.readUInt32BE(offset + 12);
    const payload = buffer.subarray(offset + headerLen, offset + packetLen);
    packets.push(...expandPacket({ packetLen, headerLen, protocolVer, opcode, sequence, payload }));
    offset += packetLen;
  }
  return packets;
}

function expandPacket(packet: BiliPacket): BiliPacket[] {
  if (packet.protocolVer === 2) {
    return decodePackets(inflateSync(packet.payload));
  }
  if (packet.protocolVer === 3) {
    return decodePackets(brotliDecompressSync(packet.payload));
  }
  return [packet];
}

export function decodeJsonPayloads(buffer: Buffer): unknown[] {
  return decodeFrames(buffer).frames
    .filter((frame) => frame.json !== undefined)
    .map((frame) => frame.json);
}

export interface BiliFrame {
  opcode: number;
  json?: unknown;
}

export interface BiliDecodeResult {
  frames: BiliFrame[];
  packetCount: number;
  errors: string[];
}

/**
 * Decode a WebSocket frame, keeping every packet opcode (so auth replies can be
 * inspected) and collecting decode/parse errors instead of silently dropping them.
 */
export function decodeFrames(buffer: Buffer): BiliDecodeResult {
  const frames: BiliFrame[] = [];
  const errors: string[] = [];
  let packets: BiliPacket[] = [];
  try {
    packets = decodePackets(buffer);
  } catch (error) {
    errors.push("packet decode failed: " + (error instanceof Error ? error.message : String(error)));
    return { frames, packetCount: 0, errors };
  }
  if (packets.length === 0 && buffer.length > 0) {
    errors.push("no complete packet in " + buffer.length + "-byte frame");
  }
  for (const packet of packets) {
    if (packet.opcode !== OP_MESSAGE && packet.opcode !== OP_AUTH_REPLY) {
      frames.push({ opcode: packet.opcode });
      continue;
    }
    const text = packet.payload.toString("utf8").trim();
    if (!text) {
      frames.push({ opcode: packet.opcode });
      continue;
    }
    try {
      frames.push({ opcode: packet.opcode, json: JSON.parse(text) });
    } catch (error) {
      frames.push({ opcode: packet.opcode });
      errors.push(
        "json parse failed (op " + packet.opcode + "): " + (error instanceof Error ? error.message : String(error)),
      );
    }
  }
  return { frames, packetCount: packets.length, errors };
}

export function buildAuthPayload(input: {
  uid: number;
  roomid: number;
  key: string;
  buvid: string;
}): string {
  return JSON.stringify({
    uid: input.uid,
    roomid: input.roomid,
    protover: 3,
    buvid: input.buvid,
    platform: "web",
    type: 2,
    key: input.key,
  });
}
