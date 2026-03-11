import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../common/guards/admin.guard.js';
import { ConcertsService } from '../concerts/concerts.service.js';
import { ReservationsService } from '../reservations/reservations.service.js';
import { CreateConcertDto } from '../concerts/dto/create-concert.dto.js';
import { PaginationDto } from '../common/dto/pagination.dto.js';

@ApiTags('Admin')
@ApiSecurity('AdminKey')
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private readonly concertsService: ConcertsService,
    private readonly reservationsService: ReservationsService,
  ) {}

  @Post('concerts')
  @ApiOperation({ summary: 'Create a concert' })
  @ApiResponse({ status: 201, description: 'Concert created' })
  @ApiResponse({ status: 401, description: 'Invalid or missing admin key' })
  createConcert(@Body() dto: CreateConcertDto) {
    return this.concertsService.create(dto);
  }

  @Delete('concerts/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Soft-delete a concert (cancels all active reservations)' })
  @ApiResponse({ status: 204, description: 'Concert deleted' })
  @ApiResponse({ status: 404, description: 'Concert not found' })
  deleteConcert(@Param('id', ParseUUIDPipe) id: string) {
    return this.concertsService.softDelete(id);
  }

  @Get('reservations')
  @ApiOperation({ summary: 'Get all reservation history' })
  @ApiResponse({ status: 200, description: 'Paginated reservation list' })
  async findAllReservations(@Query() pagination: PaginationDto) {
    const [data, total] = await this.reservationsService.findAll(
      {},
      pagination.page,
      pagination.limit,
    );
    return { data, total, page: pagination.page, limit: pagination.limit };
  }
}
