import { describe, expect, it } from 'vitest';
import { BACKGROUNDING_FLAGS, buildLaunchArgs } from '../src/flags.js';
import { fixtureBrowserSpec } from './fixtures.js';

describe('buildLaunchArgs, the backgrounding triad', () => {
  it('always includes all three backgrounding flags together', () => {
    const { args } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'C:\\profiles\\p1',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    for (const flag of BACKGROUNDING_FLAGS) {
      expect(args).toContain(flag);
    }
    expect(BACKGROUNDING_FLAGS).toHaveLength(3);
  });

  it('includes the Windows occlusion fix alongside the backgrounding triad', () => {
    const { args } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'C:\\profiles\\p1',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    const features = args.filter((a) => a.startsWith('--disable-features='));
    expect(features).toHaveLength(1);
    expect(features[0]?.split('=')[1]?.split(',')).toContain('CalculateNativeWinOcclusion');
  });
});

/**
 * The launch flags this runtime passes so an unattended Chrome never stops
 * in front of a dialog, and the five it deliberately stopped passing.
 *
 * Both halves are asserted, because both halves are decisions somebody
 * could undo by accident. See `flags.ts`'s own `UNATTENDED_DIALOG_FLAGS`
 * and `UNCONDITIONAL_BASE_FLAGS` doc comments for the reasoning behind
 * each entry; the tests here only pin the outcome.
 */
describe('buildLaunchArgs, the unattended browser', () => {
  const argsFor = () =>
    buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'C:\\profiles\\p1',
      profileMode: 'persistent',
      allowNoSandbox: false,
    }).args;

  it('suppresses the crash restore bubble and the profile error dialog', () => {
    const args = argsFor();
    expect(args).toContain('--noerrdialogs');
    expect(args).toContain('--hide-crash-restore-bubble');
    expect(args).toContain('--disable-session-crashed-bubble');
  });

  it('suppresses the search engine choice screen and sync, as patchright does', () => {
    const args = argsFor();
    expect(args).toContain('--disable-search-engine-choice-screen');
    expect(args).toContain('--disable-sync');
  });

  /**
   * Exactly one `--disable-features=`, ever. Chrome keeps only the last
   * occurrence on a command line and silently discards the earlier ones,
   * so a second one added anywhere does not extend the list, it replaces
   * it. This test is the guard against that being done by accident.
   */
  it('emits exactly one --disable-features, carrying every feature it disables', () => {
    const args = argsFor();
    const features = args.filter((a) => a.startsWith('--disable-features='));
    expect(features).toHaveLength(1);
    const names = features[0]?.split('=')[1]?.split(',') ?? [];
    expect(names).toEqual(
      expect.arrayContaining([
        'CalculateNativeWinOcclusion',
        'InfiniteSessionRestore',
        'PasswordManagerOnboarding',
      ]),
    );
  });

  /**
   * The five Playwright inherited flags patchright strips and this runtime
   * now strips too. `--disable-popup-blocking` is the one a page can
   * actually read (open a window from a timer, with no gesture, and see
   * whether it works), which is why it is named first.
   */
  it('passes none of the five flags patchright strips from Playwright', () => {
    const args = argsFor();
    for (const flag of [
      '--disable-popup-blocking',
      '--disable-ipc-flooding-protection',
      '--disable-client-side-phishing-detection',
      '--disable-component-update',
      '--metrics-recording-only',
    ]) {
      expect(args).not.toContain(flag);
    }
  });

  /**
   * The one flag on this axis that does all the work, and the reason
   * `BASIC_STEALTH_PROFILE`'s JavaScript override is unnecessary as well
   * as harmful. Unconditional, at every stealth level including `'off'`.
   */
  it('always disables the AutomationControlled Blink feature, at every stealth level', () => {
    for (const stealth of ['off', 'basic', 'full'] as const) {
      const { args } = buildLaunchArgs({
        spec: { ...fixtureBrowserSpec(), stealth },
        profilePath: 'p',
        profileMode: 'persistent',
        allowNoSandbox: false,
      });
      expect(args).toContain('--disable-blink-features=AutomationControlled');
    }
  });
});

describe('buildLaunchArgs, base composition', () => {
  it('always sets --user-data-dir and --remote-debugging-port=0 explicitly', () => {
    const { args } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'C:\\profiles\\p1',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(args).toContain('--user-data-dir=C:\\profiles\\p1');
    expect(args).toContain('--remote-debugging-port=0');
  });

  it('never passes --disable-gpu by default', () => {
    const { args } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(args).not.toContain('--disable-gpu');
  });

  it('passes --disable-gpu only when told a prior GPU init failure was observed', () => {
    const { args } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
      disableGpu: true,
    });
    expect(args).toContain('--disable-gpu');
  });

  it('never passes --single-process', () => {
    const { args } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(args).not.toContain('--single-process');
  });

  it('never passes --no-sandbox unless allowNoSandbox is explicitly true', () => {
    const withoutFlag = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(withoutFlag.args).not.toContain('--no-sandbox');
    const withFlag = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: true,
    });
    expect(withFlag.args).toContain('--no-sandbox');
  });

  it('sizes the window from the spec viewport in headless mode too, so the viewport is honoured', () => {
    const built = buildLaunchArgs({
      spec: fixtureBrowserSpec({
        headless: 'new',
        viewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
        window: null,
      }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(built.args).toContain('--window-size=1440,900');
  });

  it('adds --headless=new only for headless mode new, and never the legacy bare --headless spelling', () => {
    const headlessNew = buildLaunchArgs({
      spec: fixtureBrowserSpec({ headless: 'new' }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(headlessNew.args).toContain('--headless=new');
    expect(headlessNew.args.some((a) => a === '--headless')).toBe(false);

    const off = buildLaunchArgs({
      spec: fixtureBrowserSpec({ headless: 'off' }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(off.args.some((a) => a.startsWith('--headless'))).toBe(false);
  });

  it('sets TZ in env when spec.timezoneId is set', () => {
    const { env } = buildLaunchArgs({
      spec: fixtureBrowserSpec({ timezoneId: 'America/New_York' }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(env['TZ']).toBe('America/New_York');
  });
});

describe('buildLaunchArgs, ephemeral footprint', () => {
  it('adds the smaller-footprint flags only for ephemeral profiles', () => {
    const ephemeral = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'ephemeral',
      allowNoSandbox: false,
    });
    expect(ephemeral.args).toContain('--disk-cache-size=67108864');

    const persistent = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(persistent.args).not.toContain('--disk-cache-size=67108864');
  });
});

describe('buildLaunchArgs, ARG_ALLOW / ARG_DENY screening', () => {
  it('passes through an allow-listed extra arg', () => {
    const { args, deniedExtraArgs } = buildLaunchArgs({
      spec: fixtureBrowserSpec({ extraArgs: ['--disable-gpu'] }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(args).toContain('--disable-gpu');
    expect(deniedExtraArgs).toHaveLength(0);
  });

  it('rejects a denied extra arg and reports it, deny winning over anything else', () => {
    const { args, deniedExtraArgs } = buildLaunchArgs({
      spec: fixtureBrowserSpec({ extraArgs: ['--no-sandbox', '--user-data-dir=/tmp/evil'] }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(args).not.toContain('--no-sandbox');
    expect(args.some((a) => a.includes('/tmp/evil'))).toBe(false);
    expect(deniedExtraArgs.map((d) => d.arg)).toEqual([
      '--no-sandbox',
      '--user-data-dir=/tmp/evil',
    ]);
  });

  it('rejects an extra arg on neither list', () => {
    const { args, deniedExtraArgs } = buildLaunchArgs({
      spec: fixtureBrowserSpec({ extraArgs: ['--some-unknown-flag'] }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(args).not.toContain('--some-unknown-flag');
    expect(deniedExtraArgs).toHaveLength(1);
  });
});

describe('buildLaunchArgs, stealthArgs ARG_ALLOW / ARG_DENY screening', () => {
  it('passes through an allow-listed stealth arg, same screening as extraArgs', () => {
    const { args, deniedStealthArgs } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
      stealthArgs: ['--hide-scrollbars'],
    });
    expect(args).toContain('--hide-scrollbars');
    expect(deniedStealthArgs).toHaveLength(0);
  });

  it('rejects a stealth arg ARG_DENY blocks, reporting it separately from deniedExtraArgs', () => {
    const { args, deniedStealthArgs, deniedExtraArgs } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
      stealthArgs: ['--no-sandbox'],
    });
    expect(args).not.toContain('--no-sandbox');
    expect(deniedStealthArgs.map((d) => d.arg)).toEqual(['--no-sandbox']);
    expect(deniedExtraArgs).toHaveLength(0);
  });

  it('rejects a stealth arg on neither list, the same as an unknown extraArgs entry', () => {
    const { args, deniedStealthArgs } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
      stealthArgs: ['--some-unknown-stealth-flag'],
    });
    expect(args).not.toContain('--some-unknown-stealth-flag');
    expect(deniedStealthArgs).toHaveLength(1);
  });

  it('omitting stealthArgs entirely behaves exactly as an empty array', () => {
    const { deniedStealthArgs } = buildLaunchArgs({
      spec: fixtureBrowserSpec(),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(deniedStealthArgs).toHaveLength(0);
  });
});

describe('headless launches look like a headful Chrome of the same build', () => {
  it('sends the headful user agent of the running major version when headless', () => {
    const built = buildLaunchArgs({
      spec: fixtureBrowserSpec({ headless: 'new' }),
      profilePath: 'C:profilesp1',
      profileMode: 'ephemeral',
      allowNoSandbox: false,
      browserVersion: '158.0.8127.37',
    });
    const ua = built.args.find((a) => a.startsWith('--user-agent='));
    expect(ua).toMatch(/Chrome\/158\.0\.0\.0 Safari\/537\.36$/);
    expect(ua).not.toMatch(/Headless/);
  });

  it('leaves the user agent alone headful, and when the version is unknown', () => {
    for (const o of [
      { spec: fixtureBrowserSpec({ headless: 'off' }), browserVersion: '158.0.1.2' },
      { spec: fixtureBrowserSpec({ headless: 'new' }) },
    ]) {
      const built = buildLaunchArgs({
        ...o,
        profilePath: 'C:profilesp1',
        profileMode: 'ephemeral',
        allowNoSandbox: false,
      });
      expect(built.args.some((a) => a.startsWith('--user-agent'))).toBe(false);
    }
  });

  it('keeps an asked for user agent over the headful one', () => {
    const built = buildLaunchArgs({
      spec: { ...fixtureBrowserSpec({ headless: 'new' }), userAgent: 'TestAgent/1.0' },
      profilePath: 'C:profilesp1',
      profileMode: 'ephemeral',
      allowNoSandbox: false,
      browserVersion: '158.0.1.2',
    });
    expect(built.args.filter((a) => a.startsWith('--user-agent'))).toEqual([
      '--user-agent=TestAgent/1.0',
    ]);
  });

  it('makes a headful window big enough for the page and the frame around it', () => {
    const built = buildLaunchArgs({
      spec: fixtureBrowserSpec({
        headless: 'off',
        viewport: { width: 1366, height: 768, deviceScaleFactor: 1 },
        window: null,
      }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    const [w, h] = built.args
      .find((a) => a.startsWith('--window-size='))!
      .slice('--window-size='.length)
      .split(',')
      .map(Number);
    expect(w).toBeGreaterThanOrEqual(1366);
    expect(h).toBeGreaterThan(768 + 60);
  });

  it('gives a headless window a screen bigger than itself', () => {
    const built = buildLaunchArgs({
      spec: fixtureBrowserSpec({ headless: 'new' }),
      profilePath: 'C:profilesp1',
      profileMode: 'ephemeral',
      allowNoSandbox: false,
    });
    const m = /^--screen-info=\{(\d+)x(\d+)\}$/.exec(
      built.args.find((a) => a.startsWith('--screen-info=')) ?? '',
    );
    expect(m).not.toBeNull();
    const size = built.args
      .find((a) => a.startsWith('--window-size='))!
      .slice('--window-size='.length)
      .split(',')
      .map(Number);
    expect(Number(m![1])).toBeGreaterThanOrEqual(size[0]!);
    expect(Number(m![2])).toBeGreaterThan(size[1]!);
  });
});

describe('a fake camera and microphone are allowed for call tests', () => {
  it('passes the two fake media switches and refuses the file capture one', () => {
    const built = buildLaunchArgs({
      spec: {
        ...fixtureBrowserSpec(),
        extraArgs: [
          '--use-fake-device-for-media-stream',
          '--use-fake-ui-for-media-stream',
          '--use-file-for-fake-video-capture=C:/x.y4m',
        ],
      },
      profilePath: 'p',
      profileMode: 'ephemeral',
      allowNoSandbox: false,
    });
    expect(built.args).toContain('--use-fake-device-for-media-stream');
    expect(built.args).toContain('--use-fake-ui-for-media-stream');
    expect(built.deniedExtraArgs.map((d) => d.arg)).toEqual([
      '--use-file-for-fake-video-capture=C:/x.y4m',
    ]);
  });
});

describe('BrowserSpec.userAgent reaches the command line', () => {
  // Regression guard. This field was accepted by the API, persisted, read
  // back, and compared for instance reuse, and then never emitted by this
  // runtime, so a caller asking for a user agent got Chrome's default and
  // no error. That silence is the whole problem: a bot check failing
  // because of an unset user agent looks nothing like a dropped field.
  it('emits --user-agent when the spec names one', () => {
    const built = buildLaunchArgs({
      spec: {
        ...fixtureBrowserSpec(),
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 TestAgent/1.0',
      },
      profilePath: 'C:profilesp1',
      profileMode: 'ephemeral',
      allowNoSandbox: false,
    });
    expect(built.args).toContain(
      '--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 TestAgent/1.0',
    );
  });

  it('emits no --user-agent at all when the spec leaves it null', () => {
    const built = buildLaunchArgs({
      spec: { ...fixtureBrowserSpec(), userAgent: null },
      profilePath: 'C:profilesp1',
      profileMode: 'ephemeral',
      allowNoSandbox: false,
    });
    expect(built.args.some((a) => a.startsWith('--user-agent'))).toBe(false);
  });
});

/**
 * `BrowserSpec.proxy` reaching the command line. Launch flags only:
 * `--proxy-server` and `--proxy-bypass-list`. `username`/`password` are
 * scoped to the CDP auth layer another package owns, so this file never
 * emits anything for them; see `flags.ts`'s own comment on the `proxy`
 * block for why.
 */
describe('BrowserSpec.proxy reaches the command line', () => {
  it('emits --proxy-server when the spec names one', () => {
    const built = buildLaunchArgs({
      spec: {
        ...fixtureBrowserSpec(),
        proxy: {
          server: 'http://proxy.example.test:8080',
          bypass: [],
          username: null,
          password: null,
        },
      },
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(built.args).toContain('--proxy-server=http://proxy.example.test:8080');
  });

  it('emits a semicolon separated --proxy-bypass-list only when bypass is non-empty', () => {
    const withBypass = buildLaunchArgs({
      spec: {
        ...fixtureBrowserSpec(),
        proxy: {
          server: 'http://proxy.example.test:8080',
          bypass: ['*.internal.test', '127.0.0.1'],
          username: null,
          password: null,
        },
      },
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(withBypass.args).toContain('--proxy-bypass-list=*.internal.test;127.0.0.1');

    const withoutBypass = buildLaunchArgs({
      spec: {
        ...fixtureBrowserSpec(),
        proxy: {
          server: 'http://proxy.example.test:8080',
          bypass: [],
          username: null,
          password: null,
        },
      },
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(withoutBypass.args.some((a) => a.startsWith('--proxy-bypass-list'))).toBe(false);
  });

  it('emits neither proxy flag when the spec has no proxy', () => {
    const built = buildLaunchArgs({
      spec: { ...fixtureBrowserSpec(), proxy: null },
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(
      built.args.some((a) => a.startsWith('--proxy-server') || a.startsWith('--proxy-bypass-list')),
    ).toBe(false);
  });

  it('never emits a proxy flag carrying username or password', () => {
    const built = buildLaunchArgs({
      spec: {
        ...fixtureBrowserSpec(),
        proxy: {
          server: 'http://proxy.example.test:8080',
          bypass: [],
          username: 'alice',
          password: 'secret',
        },
      },
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
    expect(built.args.some((a) => a.includes('alice') || a.includes('secret'))).toBe(false);
  });
});

/**
 * Google Chrome ignores `--load-extension` since 137, so extensions go in
 * over CDP (`extensions.ts`) and the command line only has to allow that.
 */
describe('BrowserSpec.extensions on the command line', () => {
  const build = (overrides: Parameters<typeof fixtureBrowserSpec>[0]) =>
    buildLaunchArgs({
      spec: fixtureBrowserSpec(overrides),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
    });
  const SWITCH = '--enable-unsafe-extension-debugging';

  it('allows the CDP load when an unpacked extension is named, and passes no dead flag', () => {
    const { args } = build({
      extensions: [{ kind: 'path', value: 'C:\\ext\\one', trusted: true }],
    });
    expect(args).toContain(SWITCH);
    expect(args.some((a) => /load-extension|disable-extensions-except/.test(a))).toBe(false);
  });

  it('leaves the switch out when there is nothing to load', () => {
    expect(build({}).args).not.toContain(SWITCH);
    expect(
      build({ extensions: [{ kind: 'crx', value: 'C:\\a.crx', trusted: true }] }).args,
    ).not.toContain(SWITCH);
  });

  it('rejects every extension switch from extraArgs', () => {
    const evil = [
      '--load-extension=C:\\evil',
      '--disable-extensions-except=C:\\evil',
      '--enable-unsafe-extension-debugging',
    ];
    const built = build({ extraArgs: evil });
    expect(built.deniedExtraArgs.map((d) => d.arg)).toEqual(evil);
    expect(built.args.some((a) => evil.includes(a))).toBe(false);
  });
});

describe('everyday browsers', () => {
  const build = (everyday: boolean) =>
    buildLaunchArgs({
      spec: fixtureBrowserSpec({ headless: 'off' }),
      profilePath: 'p',
      profileMode: 'persistent',
      allowNoSandbox: false,
      everyday,
    }).args;

  it('keeps sound and sync, and still has what the runtime depends on', () => {
    const args = build(true);
    expect(args).not.toContain('--mute-audio');
    expect(args).not.toContain('--disable-sync');
    for (const flag of BACKGROUNDING_FLAGS) expect(args).toContain(flag);
    expect(args).toContain('--remote-debugging-port=0');
    expect(args).toContain('--remote-debugging-address=127.0.0.1');
    expect(args).toContain('--noerrdialogs');
  });

  it('changes nothing unless asked for', () => {
    expect(build(false)).toContain('--mute-audio');
    expect(build(false)).toContain('--disable-sync');
  });
});
