import { LogMailTransport, SmtpTransport } from '@nestjs/mail';
import { createMailTransport } from './mail-transport.factory';

describe('createMailTransport', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it('uses SMTP when configured', () => {
    process.env.SMTP_URL = 'smtp://user:pass@smtp.example.com:587';
    expect(createMailTransport()).toBeInstanceOf(SmtpTransport);
  });

  it('logs instead of sending outside production', () => {
    delete process.env.SMTP_URL;
    process.env.NODE_ENV = 'test';
    expect(createMailTransport()).toBeInstanceOf(LogMailTransport);
  });

  it('refuses to log links in production', () => {
    delete process.env.SMTP_URL;
    process.env.NODE_ENV = 'production';
    expect(() => createMailTransport()).toThrow(/SMTP_URL/);
  });
});
