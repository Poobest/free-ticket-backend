import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';

export class CreateConcertDto {
  @ApiProperty({ example: 'Rock Under the Stars' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'An outdoor rock concert featuring local bands.' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: 200, minimum: 1 })
  @IsInt()
  @Min(1)
  totalSeats: number;
}
