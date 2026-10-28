import { BadRequestException } from '@nestjs/common';
import { storageKey, validateUpload } from './file-validation';

const file = (originalname: string, mimetype: string, size = 1024) => ({
  originalname,
  mimetype,
  size,
});

describe('validateUpload', () => {
  it('accepts an allowed extension with a matching MIME', () => {
    expect(validateUpload(file('Notes.PDF', 'application/pdf'))).toEqual({
      extension: 'pdf',
      mimeType: 'application/pdf',
    });
  });

  it('rejects a missing file, an unsupported extension and a mismatched MIME', () => {
    expect(() => validateUpload(undefined)).toThrow(BadRequestException);
    expect(() =>
      validateUpload(file('a.exe', 'application/octet-stream')),
    ).toThrow(BadRequestException);
    expect(() => validateUpload(file('a.pdf', 'image/png'))).toThrow(
      BadRequestException,
    );
  });

  it('rejects files over 20MB', () => {
    expect(() =>
      validateUpload(file('a.pdf', 'application/pdf', 20 * 1024 * 1024 + 1)),
    ).toThrow(BadRequestException);
  });

  it('ignores directory components in the original name', () => {
    expect(
      validateUpload(file('../../etc/passwd.pdf', 'application/pdf')).extension,
    ).toBe('pdf');
  });
});

describe('storageKey', () => {
  it('generates a year-scoped uuid key and never echoes the filename', () => {
    const key = storageKey('pdf');
    expect(key).toMatch(/^resources\/\d{4}\/[0-9a-f-]{36}\.pdf$/);
    expect(storageKey('pdf')).not.toBe(key);
  });
});
