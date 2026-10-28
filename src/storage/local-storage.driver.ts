import { Injectable, Logger } from '@nestjs/common';
import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import { dirname, join, normalize, sep } from 'path';
import { StorageDriver } from './storage.types';

@Injectable()
export class LocalStorageDriver implements StorageDriver {
  private readonly logger = new Logger(LocalStorageDriver.name);
  private readonly root = normalize(process.env.UPLOAD_DIR ?? 'upload');

  async put(key: string, data: Buffer): Promise<void> {
    const path = this.resolve(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.resolve(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }

  // Keys are generated server-side, but containment is still checked against traversal.
  private resolve(key: string): string {
    const path = normalize(join(this.root, key));
    if (!path.startsWith(this.root + sep) && path !== this.root) {
      this.logger.warn(`Rejected storage key escaping the upload root: ${key}`);
      throw new Error('Invalid storage key');
    }
    return path;
  }
}
