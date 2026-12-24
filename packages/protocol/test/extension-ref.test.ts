import { describe, expect, it } from 'vitest';
import { extensionRefFromStored } from '../src/index.js';

describe('extensionRefFromStored', () => {
  it('reads back what the router writes, without growing a prefix', () => {
    for (const kind of ['path', 'crx', 'storeId'] as const)
      expect(extensionRefFromStored(`${kind}:/ext/one`)).toEqual({
        kind,
        value: '/ext/one',
        trusted: true,
      });
  });

  it('takes a bare folder as a path, a Windows drive letter included', () => {
    for (const value of ['/ext/one', 'C:\\ext\\one'])
      expect(extensionRefFromStored(value)).toEqual({ kind: 'path', value, trusted: true });
  });
});
