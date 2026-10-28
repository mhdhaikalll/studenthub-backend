# Authentication Module

## Purpose

Provide secure identity management for students.

## Scope

- Registration - for students only
- Login - for admin and students
- Logout/session invalidation strategy
- Email verification
- Forgot password
- Password reset
- Current-user retrieval
- JWT authentication
- Role-based authorization foundation

## Registration Flow

```text
Client
 -> POST /auth/register
 -> validate DTO
 -> check email/studentId uniqueness
 -> hash password
 -> create user
 -> create email verification token
 -> send verification email
 -> return safe user/auth response
```

Never return passwordHash.

## Login Flow

```text
Client
 -> POST /auth/login
 -> validate credentials
 -> verify password hash
 -> verify account status
 -> verify user's role
 -> issue JWT
 -> return authentication result
```

JWT payload should contain only necessary claims, e.g.:

```text
sub
role
```

Do not put sensitive profile data in JWT.

## Email Verification

```text
Register
 -> verification token
 -> email
 -> user clicks verification link
 -> backend validates token
 -> mark isEmailVerified=true
 -> consume token
```

Verification tokens should be short-lived and single-use.

## Forgot Password

```text
POST /auth/forgot-password
 -> always return generic success response
 -> create short-lived reset token if account exists
 -> send reset email
```

Avoid revealing whether an email exists.

## Reset Password

```text
POST /auth/reset-password
 -> validate reset token
 -> validate new password
 -> hash password
 -> update user
 -> consume token
 -> invalidate relevant sessions/tokens if applicable
```

## Backend Components

```text
auth/
  auth.module.ts
  auth.controller.ts
  auth.service.ts
  strategies/
  guards/
  dto/
```

Suggested packages:

- @nestjs/jwt
- @nestjs/passport
- passport
- passport-jwt
- bcrypt
- class-validator
- class-transformer

NestJS officially documents JWT bearer-token authentication and protected routes through guards.

## Security Requirements

- Never store plaintext passwords.
- Never expose password hashes.
- Keep JWT secret in environment configuration.
- Validate all DTOs.
- Rate-limit login/reset endpoints where practical.
- Use secure cookie/token strategy appropriate to the frontend deployment.
- Do not log passwords, tokens, reset links, or verification tokens.
