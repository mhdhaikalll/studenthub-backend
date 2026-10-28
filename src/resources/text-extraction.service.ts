import { Injectable, Logger } from '@nestjs/common';
import AdmZip from 'adm-zip';
import { PDFParse } from 'pdf-parse';

// Extraction runs on the request path, so every input is bounded: a zip can
// declare gigabytes of inflated output, and a PDF can contain an unbounded
// text stream. Caps are far above any real assignment document.
export const MAX_ARCHIVE_ENTRIES = 512;
export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 100_000;

const DOCX_SLIDE = /^word\/document\.xml$|^ppt\/slides\/slide\d+\.xml$/;

// shortcut: text extraction is best-effort; an unreadable file uploads without
// levels 2-3 rather than failing. Add OCR when scanned PDFs matter.
@Injectable()
export class TextExtractionService {
  private readonly logger = new Logger(TextExtractionService.name);

  async extract(buffer: Buffer, fileType: string): Promise<string | null> {
    try {
      const text = await this.read(buffer, fileType.toLowerCase());
      const trimmed = text?.trim();
      return trimmed ? trimmed.slice(0, MAX_EXTRACTED_CHARS) : null;
    } catch (error) {
      this.logger.warn(
        `Text extraction failed for ${fileType}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private async read(buffer: Buffer, fileType: string): Promise<string | null> {
    if (fileType === 'txt' || fileType === 'csv') {
      return buffer.toString('utf8');
    }
    if (fileType === 'pdf') {
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try {
        const result = await parser.getText();
        return result.text;
      } finally {
        await parser.destroy();
      }
    }
    if (fileType === 'docx' || fileType === 'pptx') {
      return this.readOffice(buffer);
    }
    return null;
  }

  // Both DOCX and PPTX are zipped XML. The size gate reads only the declared
  // header sizes, so a decompression bomb is rejected before any entry is
  // inflated.
  private async readOffice(buffer: Buffer): Promise<string | null> {
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries();

    if (entries.length > MAX_ARCHIVE_ENTRIES) {
      throw new Error(
        `Archive has ${entries.length} entries (max ${MAX_ARCHIVE_ENTRIES})`,
      );
    }

    const matched = entries.filter((entry) => DOCX_SLIDE.test(entry.entryName));
    const declaredBytes = matched.reduce(
      (total, entry) => total + entry.header.size,
      0,
    );
    if (declaredBytes > MAX_ARCHIVE_BYTES) {
      throw new Error(
        `Archive declares ${declaredBytes} bytes (max ${MAX_ARCHIVE_BYTES})`,
      );
    }

    const parts: string[] = [];
    let budget = MAX_ARCHIVE_BYTES;
    for (const entry of matched) {
      // Never inflate an entry that would blow the remaining budget.
      if (entry.header.size > budget) {
        throw new Error('Archive entry exceeds the extraction budget');
      }
      const data = entry.getData();
      budget -= data.length;
      parts.push(data.toString('utf8'));
      // Yield so one large document cannot starve the event loop.
      await new Promise(setImmediate);
    }

    return parts.join(' ').replace(/<[^>]+>/g, ' ');
  }
}
