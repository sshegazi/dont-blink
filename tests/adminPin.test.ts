// @vitest-environment node
// (Node's built-in Web Crypto is the independent reference the hand-written SHA-256 is checked against.)
import { describe, it, expect } from 'vitest';
import { FakeClock } from '../src/core/clock';
import { sha256Hex } from '../src/admin/sha256';
import { MemoryKeyValueStore } from '../src/admin/keyValueStore';
import { PinGate, lockoutMs, MAX_LOCKOUT_MS } from '../src/admin/pinGate';

const reference = async (s: string): Promise<string> => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

describe('SHA-256 (hand-written, so it is checked against known answers)', () => {
  it('matches the NIST test vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });
  it('agrees with Node on lengths around the block boundaries and on non-ASCII text', async () => {
    for (const n of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 1000]) {
      const s = 'x'.repeat(n);
      expect(sha256Hex(s)).toBe(await reference(s));
    }
    const t = 'Zoë 世界 \u{1F441}';
    expect(sha256Hex(t)).toBe(await reference(t));
  });
});

function setup(opts: { autoLockMs?: number } = {}) {
  const clock = new FakeClock();
  let wall = 1_000_000;
  const storage = new MemoryKeyValueStore();
  const make = () => new PinGate({ storage, clock, wall: () => wall, defaultPin: () => '1234', makeSalt: () => 'salt', autoLockMs: opts.autoLockMs });
  const gate = make();
  const pass = (ms: number) => { clock.advance(ms); wall += ms; };
  return { gate, storage, clock, pass, make };
}

describe('PIN gate', () => {
  it('starts locked, and the factory PIN opens it (with a warning that it is still the factory PIN)', () => {
    const { gate } = setup();
    expect(gate.getSnapshot()).toMatchObject({ unlocked: false, usingDefaultPin: true });
    expect(gate.tryUnlock('1234')).toBe('ok');
    expect(gate.getSnapshot().unlocked).toBe(true);
  });
  it('a wrong PIN does not open it', () => {
    const { gate } = setup();
    expect(gate.tryUnlock('0000')).toBe('wrong');
    expect(gate.getSnapshot()).toMatchObject({ unlocked: false, failures: 1 });
  });
  it('lockout schedule: free tries, then 30 s doubling, capped at 5 minutes', () => {
    expect([0, 1, 2].map(lockoutMs)).toEqual([0, 0, 0]);
    expect([3, 4, 5, 6].map(lockoutMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
    expect(lockoutMs(7)).toBe(MAX_LOCKOUT_MS);
    expect(lockoutMs(50)).toBe(MAX_LOCKOUT_MS);
  });
  it('after three wrong tries even the right PIN is refused until the lockout is over', () => {
    const { gate, pass } = setup();
    gate.tryUnlock('1'); gate.tryUnlock('2'); gate.tryUnlock('3');
    expect(gate.getSnapshot().lockedForMs).toBe(30_000);
    expect(gate.tryUnlock('1234')).toBe('locked');
    pass(29_000);
    expect(gate.tryUnlock('1234')).toBe('locked');
    pass(1_001);
    expect(gate.tryUnlock('1234')).toBe('ok');
    expect(gate.getSnapshot().failures).toBe(0);
  });
  it('a try during the lockout does not make it longer', () => {
    const { gate, pass } = setup();
    gate.tryUnlock('1'); gate.tryUnlock('2'); gate.tryUnlock('3');
    gate.tryUnlock('4'); gate.tryUnlock('5');
    pass(30_001);
    expect(gate.tryUnlock('0000')).toBe('wrong'); // the 4th miss: 60 s
    expect(gate.getSnapshot().lockedForMs).toBe(60_000);
  });
  it('the lockout survives a page reload (a new gate on the same storage)', () => {
    const { gate, make } = setup();
    gate.tryUnlock('1'); gate.tryUnlock('2'); gate.tryUnlock('3');
    const reloaded = make();
    expect(reloaded.getSnapshot().lockedForMs).toBe(30_000);
    expect(reloaded.tryUnlock('1234')).toBe('locked');
  });
  it('a wall clock set far backwards cannot stretch the lockout past its maximum', () => {
    const { gate, storage } = setup();
    storage.set('dont-blink.admin.lockout', JSON.stringify({ failures: 9, until: 1_000_000 + 99_999_999 }));
    expect(gate.getSnapshot().lockedForMs).toBe(0); // snapshot was taken before; re-read through a new gate
    const g2 = new PinGate({ storage, clock: new FakeClock(), wall: () => 1_000_000, defaultPin: () => '1234' });
    expect(g2.getSnapshot().lockedForMs).toBe(MAX_LOCKOUT_MS);
  });
  it('locks itself after the idle time, and activity keeps it open', () => {
    const { gate, pass } = setup({ autoLockMs: 60_000 });
    gate.tryUnlock('1234');
    pass(50_000); gate.touch(); gate.tick();
    expect(gate.getSnapshot().unlocked).toBe(true);
    pass(59_000); gate.tick();
    expect(gate.getSnapshot().unlocked).toBe(true);
    pass(2_000); gate.tick();
    expect(gate.getSnapshot()).toMatchObject({ unlocked: false, autoLockInMs: null });
  });
  it('lock() locks it at once', () => {
    const { gate } = setup();
    gate.tryUnlock('1234'); gate.lock();
    expect(gate.getSnapshot().unlocked).toBe(false);
  });

  describe('changing the PIN', () => {
    it('needs the screen to be unlocked and the current PIN; the new PIN must be 4 to 8 digits', () => {
      const { gate } = setup();
      expect(gate.changePin('1234', '5678')).toBe('not_unlocked');
      gate.tryUnlock('1234');
      expect(gate.changePin('9999', '5678')).toBe('wrong_current');
      for (const bad of ['123', '123456789', 'abcd', '12 34', '']) expect(gate.changePin('1234', bad)).toBe('invalid');
      expect(gate.changePin('1234', '5678')).toBe('ok');
    });
    it('afterwards only the new PIN works, also after a reload, and the warning goes away', () => {
      const { gate, make } = setup();
      gate.tryUnlock('1234'); gate.changePin('1234', '5678');
      expect(gate.getSnapshot().usingDefaultPin).toBe(false);
      const g2 = make();
      expect(g2.tryUnlock('1234')).toBe('wrong');
      expect(g2.tryUnlock('5678')).toBe('ok');
    });
    it('the PIN is not kept in clear text', async () => {
      const { gate, storage } = setup();
      gate.tryUnlock('1234'); gate.changePin('1234', '86420');
      const raw = storage.get('dont-blink.admin.pin')!;
      expect(raw).not.toContain('86420');
      expect(JSON.parse(raw)).toEqual({ salt: 'salt', hash: await reference('salt:86420') });
    });
    it('guessing the current PIN here counts as a wrong try', () => {
      const { gate } = setup();
      gate.tryUnlock('1234');
      gate.changePin('0', '5678'); gate.changePin('0', '5678'); gate.changePin('0', '5678');
      expect(gate.getSnapshot().lockedForMs).toBe(30_000);
      expect(gate.changePin('1234', '5678')).toBe('locked');
    });
  });
});
