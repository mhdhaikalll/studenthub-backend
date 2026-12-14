import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MailModule } from '@nestjs/mail';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailService } from './email.service';
import { jwtOptions } from './jwt.config';
import { mailModuleOptions } from './mail-transport.factory';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({ useFactory: jwtOptions }),
    MailModule.forRootAsync({ useFactory: mailModuleOptions }),
  ],
  controllers: [AuthController],
  providers: [AuthService, EmailService, JwtStrategy],
  exports: [AuthService, EmailService, JwtModule],
})
export class AuthModule {}
