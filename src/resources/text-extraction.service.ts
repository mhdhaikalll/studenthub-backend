import { Injectable, Logger } from '@nestjs/common';
import AdmZip from 'adm-zip';
import { PDFParse } from 'pdf-parse';

// shortcut: text extraction is best-effort; an unreadable file uploads without
// levels 2-3 rather than failing. Add OCR when scanned PDFs matter.
@Injectable()
export class TextExtractionService {
  private readonly logger = new Logger(TextExtractionService.name);

  async extract(buffer: Buffer, fileType: string): Promise<string | null> {
    try {
      const text = await this.read(buffer, fileType.toLowerCase());
      return text?.trim() ? text : null;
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
      // Both are zipped XML; strip tags rather than pull in an office parser.
      const zip = new AdmZip(buffer);
      return zip
        .getEntries()
        .filter((entry) =>
          /^word\/document\.xml$|^ppt\/slides\/slide\d+\.xml$/.test(
            entry.entryName,
          ),
        )
        .map((entry) => entry.getData().toString('utf8'))
        .join(' ')
        .replace(/<[^>]+>/g, ' ');
    }
    return null;
  }
}
