// Server settings (.env). The server holds NO AI keys: every visitor brings their own,
// sent per request in headers (see ai/context.ts). Nothing user-specific is stored on disk.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(ROOT, '.env');
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const env = process.env;
const str = (k: string, d = '') => (env[k] ?? d).trim();

export const config = {
  port: Number(str('PORT', '5188')) || 5188,
  /** Set to "mock" ONLY for automated tests: uses a fake image painter that needs no key. */
  imageProvider: str('IMAGE_PROVIDER', 'openai').toLowerCase(),
  /** Fixed on the server (never user supplied) so visitors cannot point it at internal addresses. */
  openaiBaseUrl: str('OPENAI_BASE_URL', 'https://api.openai.com/v1').replace(/\/+$/, ''),
  /** Set TRUST_PROXY=1 when hosted behind a proxy (Render, Fly, Railway, nginx...) so rate limits see real IPs. */
  trustProxy: str('TRUST_PROXY', '') === '1',
  host: str('HOST', '127.0.0.1'),
};
