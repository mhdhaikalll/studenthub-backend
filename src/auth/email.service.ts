import { Injectable, Logger } from '@nestjs/common';
import { Mailer } from '@nestjs/mail';

const APP_URL = () => process.env.APP_URL ?? 'http://localhost:3000';

// Delivery must never be awaited on a request path: a slow provider would turn
// register/forgot-password into a timeout, and a provider failure must not roll
// back an already-committed account.
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(private readonly mailer: Mailer) {}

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
    // Mailer already retries transient failures; this only stops one from escaping
    // into a request that has already committed.
    return this.mailer
      .send({ to: email, subject, text: body })
      .then(() => undefined)
      .catch((error: Error) => {
        this.logger.error(
          `Mail delivery failed for ${email}: ${error.message}`,
        );
      });
  }
}
