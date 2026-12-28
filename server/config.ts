// Reads settings from the .env file. Keys never leave the server.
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
  dataDir: path.resolve(ROOT, str('DATA_DIR', 'data')),
  anthropicApiKey: str('ANTHROPIC_API_KEY'),
  claudeModel: str('CLAUDE_MODEL', 'claude-opus-5-5') || 'claude-opus-5-5',
  imageProvider: str('IMAGE_PROVIDER', 'openai').toLowerCase(),
  openaiApiKey: str('OPENAI_API_KEY'),
  openaiImageModel: str('OPENAI_IMAGE_MODEL', 'gpt-image-2.6-sunburst'),
  openaiImageQuality: str('OPENAI_IMAGE_QUALITY', 'high'),
  openaiCustomSizes: str('OPENAI_CUSTOM_SIZES', 'true').toLowerCase() !== 'false',
  openaiBaseUrl: str('OPENAI_BASE_URL', 'https://api.openai.com/v1').replace(/\/+$/, ''),
};
