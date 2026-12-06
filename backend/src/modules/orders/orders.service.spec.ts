import { BadRequestException } from '@nestjs/common';
import { assertNoUnsupportedVariants } from './order-variant-guard';

describe('order variant guard', () => {
  it('rejects a selected variant rather than silently charging the base product price', () => {
    expect(() => assertNoUnsupportedVariants([
      { variantId: '44444444-4444-4444-8444-444444444444' },
    ])).toThrow(BadRequestException);
  });

  it('allows an order item without a variant', () => {
    expect(() => assertNoUnsupportedVariants([
      { variantId: undefined },
    ])).not.toThrow();
  });
});
