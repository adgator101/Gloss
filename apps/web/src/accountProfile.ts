import { createContext } from 'react';
import type { Profile } from '../../../packages/account/src/account.ts';

export const AccountProfile = createContext<Profile | null>(null);
