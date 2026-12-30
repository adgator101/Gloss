import type { Area } from './accountStorage.ts';

type Lookup<T> = (db: Area) => Promise<T>;
type Pending<T> = { link: string; jobs: Lookup<T>[]; result: Promise<T[]> };

// Join only adjacent lookups waiting for the same account lock or revision.
// The first lookup starts immediately. Nothing is acknowledged before the PUT.
export function lookupBatch<T>(run: (link: string, apply: Lookup<T[]>) => Promise<T[]>) {
  let pending: Pending<T> | undefined;
  return {
    separate() {
      pending = undefined;
    },
    async add(link: string, lookup: Lookup<T>) {
      if (pending && pending.link === link && pending.jobs.length < 16) {
        const offset = pending.jobs.push(lookup) - 1;
        return (await pending.result)[offset];
      }
      const jobs = [lookup];
      let started = false;
      const result = run(link, async (db) => {
        started = true;
        if (pending?.jobs === jobs) pending = undefined;
        const changes: Record<string, unknown> = {};
        const area: Area = {
          linkId: db.linkId,
          findWord: db.findWord,
          async get(keys) {
            return { ...(await db.get(keys)), ...changes };
          },
          async set(values) {
            Object.assign(changes, values);
          },
        };
        const answers: T[] = [];
        for (const job of jobs) answers.push(await job(area));
        await db.set(changes);
        return answers;
      });
      if (!started) pending = { link, jobs, result };
      try {
        return (await result)[0];
      } finally {
        if (pending?.jobs === jobs) pending = undefined;
      }
    },
  };
}
