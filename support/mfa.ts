import { createHmac } from 'node:crypto';

const PERIOD_MS = 30_000;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * The second factor of an account: the secret of its authenticator app and its recovery codes. The API takes
 * every code once and the app shows a new one only every 30 seconds, so the tests mostly spend recovery codes.
 */
export class SecondFactor {
  constructor(
    readonly secret: string,
    public recoveryCodes: string[] = [],
    /** The number of the 30 seconds whose code was used last. */
    public lastStep = 0,
  ) {}

  /** A code of the authenticator app that was not used yet. The API also takes the next one already. */
  async appCode(): Promise<string> {
    const step = Math.max(Math.floor(Date.now() / PERIOD_MS), this.lastStep + 1);
    this.lastStep = step;
    const wait = (step - 1) * PERIOD_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    return totp(this.secret, step);
  }
}

/** RFC 6238, as the authenticator apps do it: SHA-1, 6 digits, 30 seconds. */
function totp(secret: string, step: number): string {
  if (!/^[A-Z2-7]+$/.test(secret))
    throw new Error('the key of the authenticator app is not Base32');
  const bits = [...secret].map((c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const number = mac.readUInt32BE(mac[mac.length - 1]! & 0xf) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}
