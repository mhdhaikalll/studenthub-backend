import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiExtraModels,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Public } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import {
  ApiDuplicateResourceError,
  ApiForbiddenError,
  ApiInsufficientPointsError,
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/swagger/api-responses';
import {
  ListResourcesDto,
  UpdateResourceDto,
  UploadResourceDto,
} from './dto/resource.dto';
import { ResourceDto, ResourceListDto } from './dto/resource-response.dto';
import { ResourceSummaryDto } from './dto/resource-summary.dto';
import { UPLOAD_LIMITS } from './file-validation';
import { ResourcesService } from './resources.service';

const MULTIPART_UPLOAD_BODY = {
  schema: {
    allOf: [{ $ref: getSchemaPath(UploadResourceDto) }],
    type: 'object',
    required: ['file', 'title', 'category'],
    properties: {
      file: {
        type: 'string',
        format: 'binary',
        description: 'The document. PDF, DOCX, PPTX or CSV only.',
      },
    },
  },
};

const DOWNLOAD_SCHEMA = { type: 'string', format: 'binary' };

@ApiTags('Resources')
@ApiExtraModels(UploadResourceDto)
@Controller('resources')
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  @ApiOperation({
    summary: 'List resources',
    description:
      'Public. With a token, each item reports `viewerHasAccess` and `viewerHasBookmarked`; anonymous callers get `false` and `sort=recent`.',
  })
  @ApiResponse({ status: 200, type: ResourceListDto })
  @ApiValidationError()
  list(@Query() query: ListResourcesDto, @CurrentUser() user?: AuthUser) {
    return this.resources.list(query, user);
  }

  @Post()
  @ApiBearerAuth('bearer')
  @UseInterceptors(FileInterceptor('file', { limits: UPLOAD_LIMITS }))
  @ApiConsumes('multipart/form-data')
  @ApiBody(MULTIPART_UPLOAD_BODY)
  @ApiOperation({
    summary: 'Upload a resource',
    description:
      'Runs the three-level duplicate check (SHA-256, canonical text hash, TF-IDF cosine) before storing. A clean upload credits points in the same transaction as the row.',
  })
  @ApiResponse({ status: 201, type: ResourceDto })
  @ApiDuplicateResourceError()
  @ApiUnauthorizedError()
  @ApiValidationError()
  upload(
    @CurrentUser() user: AuthUser,
    @Body() dto: UploadResourceDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.resources.upload(user, dto, file);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  @ApiOperation({
    summary: 'Get a resource',
    description:
      'Public. `fileKey` is never returned; the file itself is only reachable through the download route.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: ResourceDto })
  @ApiNotFoundError()
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.resources.detail(id, user);
  }

  @Patch(':id')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Edit your resource metadata',
    description:
      'Only the uploader may edit. The stored file itself is immutable.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: ResourceDto })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  @ApiNotFoundError()
  @ApiValidationError()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateResourceDto,
  ) {
    return this.resources.update(id, user, dto);
  }

  @Delete(':id')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete your resource',
    description:
      'Deletes the row and the stored object. Earned points are not clawed back and buyers are not refunded.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({
    status: 204,
    description: 'Resource and stored file deleted.',
  })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  @ApiNotFoundError()
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.resources.remove(id, user);
  }

  @Post(':id/bookmark')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Bookmark a resource',
    description:
      'Idempotent: bookmarking an already bookmarked resource succeeds.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 204, description: 'Bookmark stored.' })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  async bookmark(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.resources.bookmark(id, user.id);
  }

  @Delete(':id/bookmark')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Remove your bookmark',
    description: 'Succeeds even when no bookmark exists.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 204, description: 'Bookmark removed.' })
  @ApiUnauthorizedError()
  async unbookmark(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.resources.unbookmark(id, user.id);
  }

  @Get(':id/summary')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Get a bounded excerpt of a resource',
    description:
      'Authenticated. Returns at most 4000 characters of the text extracted at upload time, plus `truncated` when more text exists. No point charge: this is a summary, not the file, and `fileUrl`/`fileKey` are never returned.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: ResourceSummaryDto })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  summary(@Param('id', ParseUUIDPipe) id: string) {
    return this.resources.summary(id);
  }

  @Get(':id/download')
  @ApiBearerAuth('bearer')
  @ApiProduces(
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/csv',
    'application/octet-stream',
  )
  @ApiOperation({
    summary: 'Download a resource file',
    description:
      'Charges 1 point on the first download by a non-owner, then re-downloads are free. The uploader and ADMINs are never charged. The file is streamed; the storage path is never exposed.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({
    status: 200,
    description: 'Raw file bytes with `Content-Disposition: attachment`.',
    content: {
      'application/octet-stream': { schema: DOWNLOAD_SCHEMA },
    },
  })
  @ApiInsufficientPointsError()
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.resources.download(id, user);
    res.set({
      'Content-Type': file.mimeType,
      // RFC 5987 filename* keeps non-ASCII names intact.
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    });
    return new StreamableFile(file.data);
  }
}
