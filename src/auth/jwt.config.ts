import { JwtModuleOptions } from '@nestjs/jwt';

const PLACEHOLDER = 'dev-only-jwt-secret-change-me';
const MIN_SECRET_LENGTH = 16;

export function jwtOptions(): JwtModuleOptions {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error('JWT_SECRET is required');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    (secret === PLACEHOLDER || secret.length < MIN_SECRET_LENGTH)
  ) {
    throw new Error(
      'JWT_SECRET must be a non-placeholder secret of at least 16 characters in production',
    );
  }

  return {
    secret,
    signOptions: {
      expiresIn: (process.env.JWT_EXPIRES_IN ??
        '7d') as `${number}${'s' | 'm' | 'h' | 'd'}`,
    },
  };
}
