import { BadRequestException } from '@nestjs/common';
import { ErrorCode } from '../../common/error-codes';

export function assertNoUnsupportedVariants(
  items: Array<{ variantId?: string | null }>,
): void {
  if (items.some((item) => item.variantId)) {
    throw new BadRequestException({
      code: ErrorCode.ValidationFailed,
      message: 'اختيارات المنتجات غير مدعومة حاليًا؛ يرجى اختيار المنتج الأساسي فقط',
    });
  }
}
