// Pages load lazily, and `pnpm check` runs every package's tests at once: on a cold or busy
// machine the first render can take several seconds, longer than Testing Library's 1 s default.
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 10_000 });
