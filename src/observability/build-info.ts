import { readFileSync } from 'fs';
import { resolve } from 'path';

export interface BuildInfo {
  version: string;
  gitSha: string;
  buildTime: string | null;
  imageTag: string;
  nodeVersion: string;
  startedAt: string;
}

function packageVersion(): string {
  try {
    const raw = readFileSync(resolve(process.cwd(), 'package.json'), 'utf8');
    return (JSON.parse(raw) as { version?: string }).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

// Read once: none of these change while the process runs. GIT_SHA and
// BUILD_TIME are baked into the image by the Dockerfile's build args.
const startedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();
let cached: BuildInfo | null = null;

export function buildInfo(): BuildInfo {
  cached ??= {
    version: clean(process.env.APP_VERSION) ?? packageVersion(),
    gitSha: clean(process.env.GIT_SHA) ?? 'unknown',
    buildTime: clean(process.env.BUILD_TIME),
    imageTag: clean(process.env.IMAGE_TAG) ?? 'local',
    nodeVersion: process.version,
    startedAt,
  };
  return cached;
}
