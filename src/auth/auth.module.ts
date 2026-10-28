import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import {
  EmailService,
  LocalLogTransport,
  MAIL_TRANSPORT,
} from './email.service';
import { jwtOptions } from './jwt.config';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({ useFactory: jwtOptions }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    EmailService,
    JwtStrategy,
    { provide: MAIL_TRANSPORT, useClass: LocalLogTransport },
  ],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
