import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReservationsService } from './reservations.service.js';
import { ReservationsController } from './reservations.controller.js';
import { Reservation } from './entities/reservation.entity.js';
import { Concert } from '../concerts/entities/concert.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Reservation, Concert])],
  controllers: [ReservationsController],
  providers: [ReservationsService],
  exports: [ReservationsService],
})
export class ReservationsModule {}
