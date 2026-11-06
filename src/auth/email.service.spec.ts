import { Mailer } from '@nestjs/mail';
import { EmailService } from './email.service';

interface Sent {
  to: string;
  subject: string;
  text: string;
}

function build() {
  const sent: Sent[] = [];
  const mailer = {
    send: (message: { to: string; subject: string; text?: string }) => {
      sent.push({
        to: message.to,
        subject: message.subject,
        text: message.text ?? '',
      });
      return Promise.resolve({ messageId: '<x@y>', accepted: [message.to] });
    },
  } as unknown as Mailer;
  return { service: new EmailService(mailer), sent };
}

describe('EmailService', () => {
  it('puts the verification token in the link', async () => {
    const { service, sent } = build();

    await service.sendVerification('a@b.my', 'deadbeef');

    expect(sent[0].to).toBe('a@b.my');
    expect(sent[0].subject).toMatch(/verify/i);
    expect(sent[0].text).toContain('deadbeef');
  });

  it('puts the reset token in the link', async () => {
    const { service, sent } = build();

    await service.sendPasswordReset('a@b.my', 'cafebabe');

    expect(sent[0].subject).toMatch(/reset/i);
    expect(sent[0].text).toContain('cafebabe');
  });

  it('swallows a provider failure instead of rejecting the caller', async () => {
    const mailer = {
      send: () => Promise.reject(new Error('smtp down')),
    } as unknown as Mailer;
    const service = new EmailService(mailer);

    await expect(
      service.sendVerification('a@b.my', 'deadbeef'),
    ).resolves.toBeUndefined();
  });
});
