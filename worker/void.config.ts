import { defineConfig } from 'void/config';
import { readSettings, voidConfig } from './lib/settings.ts';

export default defineConfig(voidConfig(readSettings()));
