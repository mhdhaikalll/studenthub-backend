import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from './auth.decorators';
import { AuthService } from './auth.service';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResendVerificationDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto';
import { LoginResponseDto, SafeUserDto } from './dto/auth-response.dto';
import {
  ApiConflictError,
  ApiThrottledError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/swagger/api-responses';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  @ApiOperation({
    summary: 'Register a student account',
    description:
      'Creates the account, grants the welcome points and emails a verification token. Login is rejected until the email is verified.',
  })
  @ApiResponse({
    status: 201,
    description: 'Account created. The password hash is never returned.',
    type: SafeUserDto,
  })
  @ApiConflictError()
  @ApiValidationError()
  @ApiThrottledError()
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  @ApiOperation({
    summary: 'Log in and receive a JWT',
    description:
      'Returns `401` for bad credentials and for accounts that have not verified their email.',
  })
  @ApiResponse({ status: 200, type: LoginResponseDto })
  @ApiUnauthorizedError()
  @ApiValidationError()
  @ApiThrottledError()
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Public()
  @HttpCode(204)
  @Post('verify-email')
  @ApiOperation({
    summary: 'Consume an email verification token',
    description:
      'Tokens are single-use and expire 24 hours after registration.',
  })
  @ApiResponse({ status: 204, description: 'Email marked as verified.' })
  @ApiValidationError()
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    await this.auth.verifyEmail(dto.token);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(204)
  @Post('verification/resend')
  @ApiOperation({
    summary: 'Resend the email verification link',
    description:
      'Replaces any unconsumed token so an expired 24h link is not a permanent lockout. Always succeeds, whether or not the address exists.',
  })
  @ApiResponse({
    status: 204,
    description: 'Verification email sent if an unverified account exists.',
  })
  @ApiValidationError()
  @ApiThrottledError()
  async resendVerification(@Body() dto: ResendVerificationDto) {
    await this.auth.resendVerification(dto.email);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(204)
  @Post('forgot-password')
  @ApiOperation({
    summary: 'Request a password reset email',
    description:
      'Always succeeds, whether or not the address exists, so account existence is not leaked.',
  })
  @ApiResponse({
    status: 204,
    description: 'Reset email sent if the account exists.',
  })
  @ApiValidationError()
  @ApiThrottledError()
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgotPassword(dto.email);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(204)
  @Post('reset-password')
  @ApiOperation({
    summary: 'Reset the password with a reset token',
    description:
      'Tokens are single-use and expire 15 minutes after they are issued.',
  })
  @ApiResponse({
    status: 204,
    description: 'Password updated and token consumed.',
  })
  @ApiValidationError()
  @ApiThrottledError()
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto);
  }
}
