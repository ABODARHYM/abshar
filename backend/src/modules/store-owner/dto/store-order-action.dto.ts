import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength, IsIn, Matches } from 'class-validator';
import { CancellationReason } from '../../orders/order-state-machine';

const STORE_CANCELLATION_REASONS: CancellationReason[] = ['store_out_of_stock', 'store_closed', 'store_too_busy', 'other'];

export class StoreCancelOrderDto {
  @ApiPropertyOptional({ enum: STORE_CANCELLATION_REASONS, example: 'store_out_of_stock' })
  @IsOptional()
  @IsIn(STORE_CANCELLATION_REASONS)
  reasonCode?: CancellationReason;

  @ApiPropertyOptional({ example: 'تعذر توفير المنتج البديل', maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class RejectOrderDto {
  @ApiProperty({ example: 'المنتج غير متوفر حاليًا', minLength: 2, maxLength: 300 })
  @IsString()
  @Matches(/\\S/, { message: 'يجب إدخال سبب واضح للرفض' })
  @MinLength(2)
  @MaxLength(300)
  reason!: string;
}
