import { describe, expect, it } from 'vitest';
import { createDnrIdRegistry } from '@rules/dnr-id-registry';

describe('DNR ID registry (spec §11.9)', () => {
  it('allocates sequential ids from 10000', () => {
    const registry = createDnrIdRegistry();
    expect(registry.allocate('a', 1)).toEqual([10000]);
    expect(registry.allocate('b', 2)).toEqual([10001, 10002]);
  });

  it('is stable for the same rule', () => {
    const registry = createDnrIdRegistry();
    const first = registry.allocate('a', 1);
    expect(registry.allocate('a', 1)).toEqual(first);
  });

  it('never reuses released ids within a transaction', () => {
    const registry = createDnrIdRegistry();
    registry.allocate('a', 1);
    registry.release('a');
    expect(registry.allocate('b', 1)).toEqual([10001]);
  });

  it('restores from a snapshot and avoids collisions', () => {
    const registry = createDnrIdRegistry({ a: [10000], b: [10005] });
    expect(registry.allocate('a', 1)).toEqual([10000]);
    const c = registry.allocate('c', 1)[0]!;
    expect([10000, 10005]).not.toContain(c);
  });

  it('drops duplicate ids from a corrupted snapshot', () => {
    const registry = createDnrIdRegistry({ a: [10000], b: [10000] });
    const snapshot = registry.snapshot();
    expect(snapshot['a']).toEqual([10000]);
    expect(snapshot['b']).toBeUndefined();
  });

  it('snapshot round-trips', () => {
    const registry = createDnrIdRegistry();
    registry.allocate('a', 2);
    const restored = createDnrIdRegistry(registry.snapshot());
    expect(restored.allocate('a', 2)).toEqual(registry.allocate('a', 2));
  });
});
