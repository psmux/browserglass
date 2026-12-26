import { describe, expect, it } from 'vitest';
import { TargetActivationPolicy } from '../../src/session/target-activation.js';
import { CdpScreencastSource } from '../../src/stream/cdp-screencast-source.js';
import { startFakeRegistry } from '../cdp/test-helpers.js';

const spec = () => ({
  codec: 'jpeg' as const,
  quality: 80,
  maxWidth: 800,
  maxHeight: 600,
  everyNthFrame: 1,
});

/** Two tabs in one window on a Chrome that, like the real one, refuses a second screencast. */
async function setup() {
  const fake = await startFakeRegistry();
  fake.world.targetInfos = ['cdp-a', 'cdp-b'].map((targetId) => ({
    targetId,
    type: 'page',
    title: targetId,
    url: `https://${targetId}.example`,
    attached: false,
  }));
  await fake.registry.resync();
  const [a, b] = fake.registry.tabs().map((t) => t.id) as [never, never];
  const casting = new Set<string>();
  const { socket } = fake;
  const answer = socket.autoRespond;
  let refuseAll = false;
  socket.autoRespond = (msg) => {
    const session = String(msg.sessionId);
    // Answers arrive later, so calls made at the same time really overlap.
    if (msg.method === 'Page.startScreencast') {
      setTimeout(() => {
        if (casting.has(session) || refuseAll) {
          socket.emitError(msg.id, { code: -32000, message: 'Screencast is already active' });
          return;
        }
        casting.add(session);
        socket.emitResult(msg.id, {});
      }, 1);
      return;
    }
    if (msg.method === 'Page.stopScreencast') {
      setTimeout(() => {
        casting.delete(session);
        socket.emitResult(msg.id, {});
      }, 1);
      return;
    }
    answer?.(msg);
  };
  const policy = new TargetActivationPolicy({
    bridge: fake.bridge,
    registry: fake.registry,
    specFor: spec,
    onFrame: () => {},
  });
  const sa = (await fake.registry.attach(a)).id;
  const sb = (await fake.registry.attach(b)).id;
  return {
    ...fake,
    policy,
    casting,
    a,
    b,
    sa,
    sb,
    refuse: () => {
      refuseAll = true;
    },
  };
}

describe('Chrome refuses a second screencast on the same target', () => {
  it('two viewers subscribing to one tab at once share one source', async () => {
    const { policy, a, sa, casting } = await setup();
    const [one, two] = await Promise.all([
      policy.ensureSubscribed(a, sa),
      policy.ensureSubscribed(a, sa),
    ]);
    expect(one).toBe(two);
    expect(casting.size).toBe(1);
  });

  it('switching, subscribing, rebuilding and leaving at once ends with one live tab', async () => {
    const { policy, a, b, sa, sb, casting } = await setup();
    await policy.ensureSubscribed(a, sa);
    await policy.ensureSubscribed(b, sb);
    await Promise.all([
      policy.activate(b),
      policy.activate(b),
      policy.rebuild(b, sb),
      policy.ensureSubscribed(b, sb),
      policy.remove(a),
    ]);
    expect(policy.modeOf(b)).toBe('active');
    expect(policy.current(a)).toBeNull();
    expect([...casting]).toEqual([String(sb)]);
    await policy.disposeAll();
  });

  it('takes over a screencast that an earlier source never stopped, and can change its size', async () => {
    const { bridge, sa, casting } = await setup();
    casting.add(String(sa));
    const source = new CdpScreencastSource({ bridge, sessionId: sa });
    await source.start(spec(), () => {});
    await source.reconfigure({ maxWidth: 400 });
    expect(source.healthy).toBe(true);
    expect(casting.size).toBe(1);
  });

  it('removing a tab succeeds even when its neighbour cannot be streamed live', async () => {
    const { policy, a, b, sa, sb, refuse } = await setup();
    await policy.ensureSubscribed(a, sa);
    await policy.ensureSubscribed(b, sb);
    refuse();
    await expect(policy.remove(a)).resolves.toBeUndefined();
    expect(policy.modeOf(b)).toBe('background');
    await policy.disposeAll();
  });
});
