import { LogMailTransport, SmtpTransport } from '@nestjs/mail';
import {
  createMailTransport,
  mailModuleOptions,
} from './mail-transport.factory';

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

describe('mailModuleOptions', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  // A factory that took constructor parameters would compile and then fail at
  // boot with UnknownDependenciesException; zero arity proves it injects nothing.
  it('is injectable-free so forRootAsync can call it directly', () => {
    expect(mailModuleOptions.length).toBe(0);
  });

  it('builds the module options from the environment', () => {
    process.env.NODE_ENV = 'test';
    process.env.MAIL_FROM = 'No Reply <no-reply@example.com>';
    delete process.env.SMTP_URL;

    const options = mailModuleOptions();
    expect(options.transport).toBeInstanceOf(LogMailTransport);
    expect(options.from).toBe('No Reply <no-reply@example.com>');
  });
});
