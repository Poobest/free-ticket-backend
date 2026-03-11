import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ConcertsService } from './concerts.service.js';
import { PaginationDto } from '../common/dto/pagination.dto.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';

@ApiTags('Concerts')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Controller('concerts')
export class ConcertsController {
  constructor(private readonly concertsService: ConcertsService) {}

  @Get()
  @ApiOperation({ summary: 'List all concerts (including fully booked)' })
  @ApiResponse({ status: 200, description: 'Paginated concert list' })
  async findAll(@Query() pagination: PaginationDto) {
    const [data, total] = await this.concertsService.findAll(
      pagination.page,
      pagination.limit,
    );
    return { data, total, page: pagination.page, limit: pagination.limit };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single concert by ID' })
  @ApiResponse({ status: 200, description: 'Concert details' })
  @ApiResponse({ status: 404, description: 'Concert not found' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.concertsService.findOne(id);
  }
}
