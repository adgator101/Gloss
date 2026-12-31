import { UserError } from '@gloss/core/errors';

// Two events can arrive before React renders the disabled controls.
export function createWriteGate() {
  let pending = false;
  return async function run<T>(operation: () => Promise<T>): Promise<T> {
    if (pending) throw new UserError('A save is already in progress. Try again in a moment.');
    pending = true;
    try {
      return await operation();
    } finally {
      pending = false;
    }
  };
}
