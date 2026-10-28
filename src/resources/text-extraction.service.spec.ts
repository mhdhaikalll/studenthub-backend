import AdmZip from 'adm-zip';
import { TextExtractionService } from './text-extraction.service';

function zipWith(entries: Array<{ name: string; content: string }>): Buffer {
  const zip = new AdmZip();
  for (const entry of entries) {
    zip.addFile(entry.name, Buffer.from(entry.content, 'utf8'));
  }
  return zip.toBuffer();
}

describe('TextExtractionService bounds', () => {
  const service = new TextExtractionService();

  it('extracts text from a normal docx', async () => {
    const buffer = zipWith([
      { name: 'word/document.xml', content: '<w:t>Hello thesis</w:t>' },
    ]);

    await expect(service.extract(buffer, 'docx')).resolves.toContain(
      'Hello thesis',
    );
  });

  it('returns null when an archive has too many entries', async () => {
    const buffer = zipWith(
      Array.from({ length: 600 }, (_, index) => ({
        name: `word/part-${index}.xml`,
        content: 'x',
      })),
    );

    await expect(service.extract(buffer, 'docx')).resolves.toBeNull();
  });

  it('returns null when the declared inflated size exceeds the budget', async () => {
    // 64 MB of highly compressible content: tiny on the wire, huge once inflated.
    const buffer = zipWith([
      { name: 'word/document.xml', content: 'a'.repeat(64 * 1024 * 1024) },
    ]);

    expect(buffer.length).toBeLessThan(1024 * 1024);

    await expect(service.extract(buffer, 'docx')).resolves.toBeNull();
  });

  it('caps extracted text from a huge document', async () => {
    const buffer = zipWith([
      { name: 'word/document.xml', content: 'a'.repeat(200_000) },
    ]);

    const text = await service.extract(buffer, 'docx');
    expect(text).not.toBeNull();
    expect(text!.length).toBeLessThanOrEqual(100_000);
  });

  it('caps txt extraction too', async () => {
    const text = await service.extract(Buffer.alloc(200_000, 0x61), 'txt');
    expect(text!.length).toBeLessThanOrEqual(100_000);
  });

  it('returns null for an unreadable archive instead of throwing', async () => {
    await expect(
      service.extract(Buffer.from('not a zip'), 'docx'),
    ).resolves.toBeNull();
  });
});
