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
  const out: unknown[] = [];
  for (const packet of decodePackets(buffer)) {
    if (packet.opcode !== OP_MESSAGE && packet.opcode !== OP_AUTH_REPLY) continue;
    const text = packet.payload.toString("utf8").trim();
    if (!text) continue;
    try {
      out.push(JSON.parse(text));
    } catch {
      // ignore non-json frames
    }
  }
  return out;
}
