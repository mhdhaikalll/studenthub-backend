import {
  EmailService,
  LocalLogTransport,
  MailTransport,
} from './email.service';

interface Sent {
  to: string;
  subject: string;
  body: string;
}

function build() {
  const sent: Sent[] = [];
  const transport: MailTransport = {
    send: (to, subject, body) => {
      sent.push({ to, subject, body });
      return Promise.resolve();
    },
  };
  return { service: new EmailService(transport), sent, transport };
}

describe('EmailService', () => {
  it('puts the verification token in the link', async () => {
    const { service, sent } = build();

    await service.sendVerification('a@b.my', 'deadbeef');

    expect(sent[0].to).toBe('a@b.my');
    expect(sent[0].subject).toMatch(/verify/i);
    expect(sent[0].body).toContain('deadbeef');
  });

  it('puts the reset token in the link', async () => {
    const { service, sent } = build();

    await service.sendPasswordReset('a@b.my', 'cafebabe');

    expect(sent[0].subject).toMatch(/reset/i);
    expect(sent[0].body).toContain('cafebabe');
  });

  it('swallows a provider failure instead of rejecting the caller', async () => {
    const failing: MailTransport = {
      send: () => Promise.reject(new Error('smtp down')),
    };
    const service = new EmailService(failing);

    await expect(
      service.sendVerification('a@b.my', 'deadbeef'),
    ).resolves.toBeUndefined();
  });
});

describe('LocalLogTransport', () => {
  const original = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = original;
  });

  it('refuses to start in production when no real transport is configured', () => {
    process.env.NODE_ENV = 'production';
    expect(() => new LocalLogTransport()).toThrow(/MAIL_TRANSPORT/);
  });

  it('constructs outside production', () => {
    process.env.NODE_ENV = 'test';
    expect(() => new LocalLogTransport()).not.toThrow();
  });
});
