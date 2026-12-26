import { MemoryApiStore } from '../src/store.ts';
import { testApi } from './suite.ts';

testApi('Gloss Phase 4 API (memory)', () => new MemoryApiStore());
