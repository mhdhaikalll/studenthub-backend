import { Inject, Injectable, Logger } from '@nestjs/common';

export const MAIL_TRANSPORT = 'MAIL_TRANSPORT';

// Narrow port: a real provider (SMTP, SES, Resend) only has to implement this.
export interface MailTransport {
  send(to: string, subject: string, body: string): Promise<void>;
}

// Development stand-in. Logs the message body so the link is reachable from the
// console; refuses to exist in production so a misconfiguration fails loudly.
@Injectable()
export class LocalLogTransport implements MailTransport {
  private readonly logger = new Logger(LocalLogTransport.name);

  constructor() {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'MAIL_TRANSPORT is not configured: refusing to log verification links in production',
      );
    }
  }

  send(to: string, subject: string, body: string): Promise<void> {
    this.logger.log(`[mail] to=${to} subject="${subject}"\n${body}`);
    return Promise.resolve();
  }
}

const APP_URL = () => process.env.APP_URL ?? 'http://localhost:3000';

// Delivery must never be awaited on a request path: a slow provider would turn
// register/forgot-password into a timeout, and a provider failure must not roll
// back an already-committed account.
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
  ) {}

  sendVerification(email: string, token: string): Promise<void> {
    return this.deliver(
      email,
      'Verify your StudentHub email',
      `Verify your email within 24 hours: ${APP_URL()}/verify-email?token=${token}`,
    );
  }

  sendPasswordReset(email: string, token: string): Promise<void> {
    return this.deliver(
      email,
      'Reset your StudentHub password',
      `Reset your password within 15 minutes: ${APP_URL()}/reset-password?token=${token}`,
    );
  }

  private deliver(email: string, subject: string, body: string): Promise<void> {
    return this.transport.send(email, subject, body).catch((error: Error) => {
      // Swallowed on purpose: the caller has already committed its transaction.
      this.logger.error(`Mail delivery failed for ${email}: ${error.message}`);
    });
  }
}
