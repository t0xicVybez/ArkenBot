/**
 * Minecraft Java "server list ping". Connects to an already-checked address
 * while sending the typed hostname in the handshake, which proxies use to pick
 * a server.
 */
import { connect } from 'node:net';

const MAX_PACKET = 1024 * 1024;

export interface JavaStatus {
  motd: string;
  version: string;
  online: number;
  max: number;
  sample: string[];
  latency: number;
}

function varInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    const byte = v & 0x7f;
    v >>>= 7;
    bytes.push(v ? byte | 0x80 : byte);
  } while (v);
  return Buffer.from(bytes);
}

function readVarInt(buf: Buffer, offset: number): [number, number] | null {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (offset + i >= buf.length) return null;
    value |= (buf[offset + i] & 0x7f) << (7 * i);
    if (!(buf[offset + i] & 0x80)) return [value >>> 0, offset + i + 1];
  }
  throw new Error('Malformed response');
}

const packet = (...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([varInt(body.length), body]);
};

/** Flattens a chat component to plain text. */
function plainText(node: unknown, depth = 0): string {
  if (depth > 20) return '';
  if (typeof node === 'string') return node.replace(/§./g, '');
  if (Array.isArray(node)) return node.map((n) => plainText(n, depth + 1)).join('');
  if (!node || typeof node !== 'object') return '';
  const { text, extra } = node as { text?: unknown; extra?: unknown };
  return plainText(text ?? '', depth + 1) + plainText(extra ?? [], depth + 1);
}

function parseStatus(json: string, latency: number): JavaStatus {
  const data = JSON.parse(json) as {
    description?: unknown;
    version?: { name?: string };
    players?: { online?: number; max?: number; sample?: { name?: string }[] };
  };
  return {
    motd: plainText(data.description).trim(),
    version: data.version?.name ?? '',
    online: data.players?.online ?? 0,
    max: data.players?.max ?? 0,
    sample: (data.players?.sample ?? []).map((p) => p.name).filter((n): n is string => Boolean(n)),
    latency,
  };
}

export function javaPing(address: string, port: number, handshakeHost: string, timeoutMs = 8000): Promise<JavaStatus> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let buffer = Buffer.alloc(0);
    const socket = connect({ host: address, port });
    const done = (err: Error | null, status?: JavaStatus) => {
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(status!);
    };
    const timer = setTimeout(() => done(new Error('Server is offline or unreachable')), timeoutMs);

    socket.on('error', (err) => done(err));
    socket.on('close', () => done(new Error('Server closed the connection')));
    socket.on('connect', () => {
      const name = Buffer.from(handshakeHost, 'utf8');
      const portBytes = Buffer.alloc(2);
      portBytes.writeUInt16BE(port);
      socket.write(packet(varInt(0), varInt(47), varInt(name.length), name, portBytes, varInt(1)));
      socket.write(packet(varInt(0)));
    });
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      try {
        const length = readVarInt(buffer, 0);
        if (!length) return;
        if (length[0] > MAX_PACKET) return done(new Error('Response is too large'));
        if (buffer.length < length[1] + length[0]) return;
        const id = readVarInt(buffer, length[1]);
        const size = id && readVarInt(buffer, id[1]);
        if (!id || id[0] !== 0 || !size) return done(new Error('Malformed response'));
        done(null, parseStatus(buffer.toString('utf8', size[1], size[1] + size[0]), Date.now() - started));
      } catch (err) {
        done(err as Error);
      }
    });
  });
}
