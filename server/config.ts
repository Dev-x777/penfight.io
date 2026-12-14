import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

export const CONFIG = {
  port: Number(process.env.PORT) || 3001,
  jwtSecret: process.env.JWT_SECRET || 'penfight-arena-dev-secret-change-in-prod',
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || null,
  allowDemoGoogleAuth: process.env.ALLOW_DEMO_GOOGLE_AUTH !== 'false',
  dbPath: process.env.DB_PATH
    ? path.resolve(process.cwd(), process.env.DB_PATH)
    : path.resolve(process.cwd(), 'data', 'penfight.db'),
  isProduction: process.env.NODE_ENV === 'production',
};
