import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

export const SWAGGER_PATH = 'docs';
export const SWAGGER_JSON_PATH = 'docs-json';

// Docs are opt-in in production, so the schema is never published by accident.
export function swaggerEnabled(): boolean {
  const flag = process.env.SWAGGER_ENABLED;
  if (flag !== undefined) {
    return flag.trim().toLowerCase() === 'true';
  }
  return process.env.NODE_ENV !== 'production';
}

export function buildSwaggerDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('StudentHub API')
    .setDescription(
      [
        'REST API for the StudentHub academic community platform.',
        '',
        'All routes require a JWT bearer token unless marked public. Obtain a token from',
        '`POST /auth/login` and send it as `Authorization: Bearer <token>`.',
        '',
        'Feed endpoints accept the token optionally: with a token they return per-viewer',
        'state (`viewerVote`, `viewerHasAccess`, `viewerHasBookmarked`) and may order by',
        'the personalization scorer.',
      ].join('\n'),
    )
    .setVersion('1.0.0')
    .addServer('/')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Access token returned by `POST /auth/login`.',
      },
      'bearer',
    )
    .addTag(
      'Auth',
      'Registration, login, email verification and password reset.',
    )
    .addTag('Users', 'Own profile and public student profiles.')
    .addTag('Discussions', 'Question and answer threads, comments and voting.')
    .addTag('Resources', 'Academic uploads, bookmarks and paid downloads.')
    .addTag(
      'Notifications',
      'In-app notifications for the authenticated user. Real-time delivery is over the `/notifications` Socket.IO namespace, not REST.',
    )
    .addTag('System', 'Service metadata and health checks.')
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function setupSwagger(app: INestApplication): void {
  if (!swaggerEnabled()) {
    return;
  }

  const document = buildSwaggerDocument(app);
  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    jsonDocumentUrl: SWAGGER_JSON_PATH,
    swaggerOptions: {
      persistAuthorization: true,
      tagsSorter: 'alpha',
      operationsSorter: 'alpha',
    },
  });
}
