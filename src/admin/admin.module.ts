import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import { ConcertsModule } from '../concerts/concerts.module.js';
import { ReservationsModule } from '../reservations/reservations.module.js';

@Module({
  imports: [ConcertsModule, ReservationsModule],
  controllers: [AdminController],
})
export class AdminModule {}
