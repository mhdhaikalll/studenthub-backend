import {
  MailModuleOptions,
  LogMailTransport,
  MailTransport,
  SmtpTransport,
} from '@nestjs/mail';

// Picks the transport from configuration. The log transport is dev-only on purpose:
// a body holds verification and reset links, so it must never run in production.
export function createMailTransport(): MailTransport {
  const url = process.env.SMTP_URL?.trim();
  if (url) {
    return new SmtpTransport({ url });
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SMTP_URL is not configured: refusing to log verification links in production',
    );
  }
  return new LogMailTransport();
}

// The factory must stay injectable-free: a `forRootAsync` factory can only
// resolve providers it is given through `imports`, never one declared in the
// module that calls it. Reading the environment here keeps that boundary honest.
export function mailModuleOptions(): MailModuleOptions {
  return {
    transport: createMailTransport(),
    from: process.env.MAIL_FROM ?? 'StudentHub <no-reply@studenthub.local>',
  };
}
