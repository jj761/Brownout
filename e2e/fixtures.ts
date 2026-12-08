// Every spec imports `test` from here: any console error or uncaught exception on a page of
// the test's browser context fails the test. Pages in other contexts (a second "visitor"
// context) still need `failOnErrors` from the helpers.
import { expect, test as base } from '@playwright/test';
import { failOnErrors } from './helpers';

export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ context }, use) => {
      const lists: string[][] = context.pages().map(failOnErrors);
      context.on('page', (p) => lists.push(failOnErrors(p)));
      await use([]);
      // Checked after the test body, so errors logged after the last assertion still count.
      expect(lists.flat(), 'console errors or uncaught exceptions').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
