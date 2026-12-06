import { BadRequestException } from '@nestjs/common';

export function assertNoUnsupportedVariants(
  items: Array<{ variantId?: string | null }>,
): void {
  if (items.some((item) => item.variantId)) {
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'اختيارات المنتجات غير مدعومة حاليًا؛ يرجى اختيار المنتج الأساسي فقط',
    });
  }
}
