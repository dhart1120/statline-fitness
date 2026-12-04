import { describe, expect, it } from 'vitest';
import { isCloudEnabled } from './flags';

describe('isCloudEnabled', () => {
  const key = 'AIza-test';

  it('is off without an apiKey, whatever the build or flag', () => {
    expect(isCloudEnabled({ apiKey: '', prod: true, useCloudFlag: true })).toBe(false);
    expect(isCloudEnabled({ apiKey: '', prod: false, useCloudFlag: true })).toBe(false);
  });

  it('is on in production builds with a key, flag or not', () => {
    expect(isCloudEnabled({ apiKey: key, prod: true, useCloudFlag: false })).toBe(true);
    expect(isCloudEnabled({ apiKey: key, prod: true, useCloudFlag: true })).toBe(true);
  });

  it('keeps the dev server off production data by default', () => {
    expect(isCloudEnabled({ apiKey: key, prod: false, useCloudFlag: false })).toBe(false);
  });

  it('lets the dev server opt in with the flag', () => {
    expect(isCloudEnabled({ apiKey: key, prod: false, useCloudFlag: true })).toBe(true);
  });
});
