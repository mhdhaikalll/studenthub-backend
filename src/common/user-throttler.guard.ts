import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard } from '@nestjs/throttler';
import { JwtPayload } from '../auth/auth.decorators';
import { jwtSecret } from '../auth/jwt.config';

const BEARER = /^Bearer\s+(.+)$/i;

/**
 * Throttles a caller by account when the request carries a valid token, and by
 * client IP otherwise.
 *
 * Keying everything on IP fails in deployment: behind the reverse proxy, students
 * on one campus NAT share a single bucket, and so does every chatbot user,
 * because chat-api calls the API from one container address with each student's
 * own token.
 *
 * The token is verified here rather than read from `req.user`. This global guard
 * runs before the JWT guard, and public routes personalise through a
 * controller-level optional guard, so `req.user` is not set yet. An unverified
 * decode would let anyone forge a `sub` and drain another student's bucket.
 * Verification only checks the signature and expiry. Revocation (`ver`) is still
 * enforced by the auth guard, and a revoked but well-signed token can only spend
 * its own owner's budget.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  private jwt?: JwtService;

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const headers = req.headers as Record<string, unknown> | undefined;
    const subject = this.verifiedSubject(headers?.authorization);
    return subject ? `user:${subject}` : `ip:${await super.getTracker(req)}`;
  }

  private verifiedSubject(header: unknown): string | null {
    if (typeof header !== 'string') {
      return null;
    }
    const token = BEARER.exec(header)?.[1];
    if (!token) {
      return null;
    }
    try {
      this.jwt ??= new JwtService({ secret: jwtSecret() });
      const payload = this.jwt.verify<JwtPayload>(token);
      return typeof payload.sub === 'string' && payload.sub
        ? payload.sub
        : null;
    } catch {
      return null;
    }
  }
}
