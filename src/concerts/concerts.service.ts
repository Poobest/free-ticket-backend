import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Concert } from './entities/concert.entity.js';
import { Reservation, ReservationStatus } from '../reservations/entities/reservation.entity.js';
import { CreateConcertDto } from './dto/create-concert.dto.js';

@Injectable()
export class ConcertsService {
  constructor(
    @InjectRepository(Concert)
    private readonly concertRepo: Repository<Concert>,
    private readonly dataSource: DataSource,
  ) {}

  findAll(page: number, limit: number): Promise<[Concert[], number]> {
    return this.concertRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async findOne(id: string): Promise<Concert> {
    const concert = await this.concertRepo.findOne({ where: { id } });
    if (!concert) throw new NotFoundException(`Concert ${id} not found`);
    return concert;
  }

  create(dto: CreateConcertDto): Promise<Concert> {
    const concert = this.concertRepo.create({
      name: dto.name,
      description: dto.description ?? null,
      totalSeats: dto.totalSeats,
    });
    return this.concertRepo.save(concert);
  }

  async softDelete(id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const concert = await manager.findOne(Concert, { where: { id } });
      if (!concert) throw new NotFoundException(`Concert ${id} not found`);

      // Cancel all active reservations
      await manager
        .createQueryBuilder()
        .update(Reservation)
        .set({ status: ReservationStatus.CANCELLED, cancelledAt: new Date() })
        .where('concert_id = :id AND status = :status', { id, status: ReservationStatus.ACTIVE })
        .execute();

      // Reset seat counter
      await manager.update(Concert, { id }, { reservedSeats: 0 });

      // Soft-delete the concert
      await manager.softDelete(Concert, { id });
    });
  }
}
