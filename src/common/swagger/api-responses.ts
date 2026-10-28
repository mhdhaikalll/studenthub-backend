import { ApiResponse } from '@nestjs/swagger';
import {
  DuplicateResourceResponseDto,
  ErrorResponseDto,
  PaymentRequiredResponseDto,
} from './error-response.dto';

export const ApiValidationError = () =>
  ApiResponse({
    status: 400,
    description: 'Request validation failed.',
    type: ErrorResponseDto,
  });

export const ApiUnauthorizedError = () =>
  ApiResponse({
    status: 401,
    description: 'Missing, invalid or expired bearer token.',
    type: ErrorResponseDto,
  });

export const ApiForbiddenError = () =>
  ApiResponse({
    status: 403,
    description: 'Authenticated, but not allowed to act on this resource.',
    type: ErrorResponseDto,
  });

export const ApiNotFoundError = () =>
  ApiResponse({
    status: 404,
    description: 'Resource not found, or belongs to another user.',
    type: ErrorResponseDto,
  });

export const ApiConflictError = () =>
  ApiResponse({
    status: 409,
    description: 'The request conflicts with existing data.',
    type: ErrorResponseDto,
  });

export const ApiThrottledError = () =>
  ApiResponse({
    status: 429,
    description: 'Rate limit exceeded for this endpoint.',
    type: ErrorResponseDto,
  });

export const ApiInsufficientPointsError = () =>
  ApiResponse({
    status: 402,
    description: 'The caller cannot afford the download.',
    type: PaymentRequiredResponseDto,
  });

export const ApiDuplicateResourceError = () =>
  ApiResponse({
    status: 409,
    description: 'A duplicate or near-duplicate resource already exists.',
    type: DuplicateResourceResponseDto,
  });
