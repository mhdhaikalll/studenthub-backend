export const STORAGE_DRIVER = 'STORAGE_DRIVER';

export interface StorageDriver {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  // Returns null when the object is missing, so callers map it to 404 before charging.
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}
