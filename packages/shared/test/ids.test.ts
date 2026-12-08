import { describe, expect, it } from 'vitest';
import { newId, newSlug } from '../src/index';

describe('ids', () => {
  it('creates 10-char ids that are unique', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newId()));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(id).toHaveLength(10);
  });

  it('creates alphanumeric slugs', () => {
    expect(newSlug()).toMatch(/^[0-9a-zA-Z]{10}$/);
  });
});
