import { defineEnv, string } from 'void/env';

export default defineEnv({
  OBSERVATION_CLIENT_ID: string().optional(),
  OBSERVATION_CLIENT_SECRET: string().optional(),
});
