jest.mock('../notifications/notifications.service', () => ({
  NotificationsService: class NotificationsService {},
}));

import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';

describe('OrdersService product variants', () => {
  it('rejects a selected variant instead of silently charging the base product price', async () => {
    const repo = {
      findByIdempotencyKey: jest.fn().mockResolvedValue(null),
      getStoreForOrder: jest.fn(),
    };
    const service = new OrdersService(
      repo as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(
      service.create('customer-1', {
        storeId: '11111111-1111-4111-8111-111111111111',
        addressId: '22222222-2222-4222-8222-222222222222',
        items: [{
          productId: '33333333-3333-4333-8333-333333333333',
          variantId: '44444444-4444-4444-8444-444444444444',
          quantity: 1,
        }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(repo.getStoreForOrder).not.toHaveBeenCalled();
  });
});
