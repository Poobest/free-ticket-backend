import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Reservation } from '../../reservations/entities/reservation.entity.js';

@Entity('concerts')
@Check('"total_seats" > 0')
@Check('"reserved_seats" >= 0')
@Check('"reserved_seats" <= "total_seats"')
export class Concert {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'total_seats', type: 'int' })
  totalSeats: number;

  @Column({ name: 'reserved_seats', type: 'int', default: 0 })
  reservedSeats: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @OneToMany(() => Reservation, (reservation) => reservation.concert)
  reservations: Reservation[];

  get availableSeats(): number {
    return this.totalSeats - this.reservedSeats;
  }

  get isFullyBooked(): boolean {
    return this.reservedSeats >= this.totalSeats;
  }
}
