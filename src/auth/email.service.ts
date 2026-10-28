import { Injectable, Logger } from '@nestjs/common';

// shortcut: no mail provider configured yet, so delivery is a log line.
// Never log the token; swap in SMTP/BullMQ when credentials exist.
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  sendVerification(email: string): Promise<void> {
    this.logger.log(`Verification email queued for ${email}`);
    return Promise.resolve();
  }

  sendPasswordReset(email: string): Promise<void> {
    this.logger.log(`Password reset email queued for ${email}`);
    return Promise.resolve();
  }
}
