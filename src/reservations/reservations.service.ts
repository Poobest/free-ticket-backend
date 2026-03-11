import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Reservation, ReservationStatus } from './entities/reservation.entity.js';
import { Concert } from '../concerts/entities/concert.entity.js';

@Injectable()
export class ReservationsService {
  constructor(
    @InjectRepository(Reservation)
    private readonly reservationRepo: Repository<Reservation>,
    @InjectRepository(Concert)
    private readonly concertRepo: Repository<Concert>,
    private readonly dataSource: DataSource,
  ) {}

  findAllByUser(
    userId: string,
    page: number,
    limit: number,
    status?: ReservationStatus,
  ): Promise<[Reservation[], number]> {
    return this.reservationRepo.findAndCount({
      where: { userId, ...(status ? { status } : {}) },
      relations: ['concert'],
      order: { reservedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  findAll(
    filters: { userId?: string; concertId?: string; status?: ReservationStatus },
    page: number,
    limit: number,
  ): Promise<[Reservation[], number]> {
    return this.reservationRepo.findAndCount({
      where: {
        ...(filters.userId ? { userId: filters.userId } : {}),
        ...(filters.concertId ? { concertId: filters.concertId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
      },
      relations: ['user', 'concert'],
      order: { reservedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async create(userId: string, concertId: string): Promise<Reservation> {
    return this.dataSource.transaction(async (manager) => {
      // Pessimistic lock to prevent race conditions
      const concert = await manager.findOne(Concert, {
        where: { id: concertId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!concert) throw new NotFoundException(`Concert ${concertId} not found`);

      if (concert.reservedSeats >= concert.totalSeats) {
        throw new UnprocessableEntityException('No seats available for this concert');
      }

      const existing = await manager.findOne(Reservation, {
        where: { userId, concertId, status: ReservationStatus.ACTIVE },
      });
      if (existing) {
        throw new ConflictException('You already have an active reservation for this concert');
      }

      const reservation = manager.create(Reservation, {
        userId,
        concertId,
        status: ReservationStatus.ACTIVE,
      });
      const saved = await manager.save(reservation);

      await manager.increment(Concert, { id: concertId }, 'reservedSeats', 1);

      return saved;
    });
  }

  async cancel(reservationId: string, userId: string): Promise<Reservation> {
    const reservation = await this.reservationRepo.findOne({
      where: { id: reservationId },
    });
    if (!reservation) throw new NotFoundException(`Reservation ${reservationId} not found`);

    if (reservation.userId !== userId) {
      throw new ForbiddenException('You do not own this reservation');
    }

    if (reservation.status !== ReservationStatus.ACTIVE) {
      throw new ConflictException('Reservation is not active');
    }

    return this.dataSource.transaction(async (manager) => {
      reservation.status = ReservationStatus.CANCELLED;
      reservation.cancelledAt = new Date();
      const updated = await manager.save(reservation);

      await manager.decrement(Concert, { id: reservation.concertId }, 'reservedSeats', 1);

      return updated;
    });
  }
}
