import { MemoryApiStore } from './memoryStore.ts';
import { testApi } from './suite.ts';

testApi('Gloss Phase 4 API (memory)', () => new MemoryApiStore());
