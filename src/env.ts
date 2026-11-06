import { existsSync } from 'fs';
import { resolve } from 'path';

// Modules decide at import time whether Redis is configured (BullMQ registers
// conditionally), and imports run before ConfigModule.forRoot can load .env.
if (existsSync(resolve(process.cwd(), '.env'))) {
  process.loadEnvFile(resolve(process.cwd(), '.env'));
}
