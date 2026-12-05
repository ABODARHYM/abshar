jest.mock('../notifications/notifications.service', () => ({
  NotificationsService: class MockNotificationsService {},
}));

jest.mock('@nestjs/jwt', () => ({
  JwtService: class MockJwtService {},
}));

import { DispatchService } from './dispatch.service';

describe('DispatchService offer notification lifecycle', () => {
  const driver = {
    user_id: 'driver-1',
    full_name: 'Driver',
    latitude: 15.4,
    longitude: 45.3,
    distance_km: '2.5',
    rating_avg: 4.8,
    availability: 'online',
  };

  function makeService(currentRound: number, availableDrivers = [driver]) {
    const repo = {
      getStoreInfo: jest.fn().mockResolvedValue({
        id: 'store-1',
        name_ar: 'متجر',
        latitude: 15.4,
        longitude: 45.3,
        zone_id: 'zone-1',
      }),
      getCurrentRound: jest.fn().mockResolvedValue(currentRound),
      getOfferedDriverIds: jest.fn().mockResolvedValue([]),
      findNearbyAvailableDrivers: jest.fn().mockResolvedValue(availableDrivers),
      findAvailableDrivers: jest.fn().mockResolvedValue(availableDrivers),
      createOffer: jest.fn().mockResolvedValue({ id: 'offer-1' }),
      removeOffer: jest.fn().mockResolvedValue(undefined),
      removeAllOffersForOrder: jest.fn().mockResolvedValue(6),
      expireOffersAndFindReadyOrders: jest.fn().mockResolvedValue({ expiredCount: 0, orders: [] }),
    };
    const notifications = {
      notifyDriverNewTask: jest.fn().mockRejectedValue(new Error('notification unavailable')),
      removeOrderReadyNotifications: jest.fn().mockResolvedValue(undefined),
    };
    return {
      service: new DispatchService(repo as any, notifications as any),
      repo,
      notifications,
    };
  }

  const params = {
    orderId: 'order-1',
    orderNumber: 'ORD-1',
    storeId: 'store-1',
    deliveryArea: 'حي الجامعة',
  };

  it('removes a tier offer when its notification cannot be queued', async () => {
    const { service, repo } = makeService(0);

    const result = await service.dispatchOrder(params);

    expect(repo.createOffer).toHaveBeenCalledTimes(1);
    expect(repo.removeOffer).toHaveBeenCalledWith('order-1', 'driver-1');
    expect(result.driversOffered).toBe(0);
  });

  it('removes a broadcast offer when its notification cannot be queued', async () => {
    const { service, repo } = makeService(3);

    const result = await service.dispatchOrder(params);

    expect(repo.createOffer).toHaveBeenCalledTimes(1);
    expect(repo.removeOffer).toHaveBeenCalledWith('order-1', 'driver-1');
    expect(result.driversOffered).toBe(0);
    expect(result.usesBroadcast).toBe(true);
  });

  it('creates offers for every eligible driver immediately, not only the first three', async () => {
    const drivers = Array.from({ length: 7 }, (_, index) => ({
      ...driver,
      user_id: `driver-${index + 1}`,
      distance_km: String(index + 1),
    }));
    const { service, repo, notifications } = makeService(0, drivers);
    notifications.notifyDriverNewTask.mockResolvedValue(undefined);

    const result = await service.dispatchOrder(params);

    expect(result.driversOffered).toBe(7);
    expect(repo.findAvailableDrivers).toHaveBeenCalledWith(expect.objectContaining({ limit: 2_147_483_647 }));
    expect(repo.createOffer).toHaveBeenCalledTimes(7);
    expect(notifications.notifyDriverNewTask).toHaveBeenCalledTimes(7);
  });

  it('broadcasts offers to every eligible driver in the final round', async () => {
    const drivers = Array.from({ length: 4 }, (_, index) => ({
      ...driver,
      user_id: `driver-${index + 1}`,
      distance_km: String(index + 1),
    }));
    const { service, repo, notifications } = makeService(3, drivers);
    notifications.notifyDriverNewTask.mockResolvedValue(undefined);

    const result = await service.dispatchOrder(params);

    expect(result.usesBroadcast).toBe(true);
    expect(result.driversOffered).toBe(4);
    expect(repo.findAvailableDrivers).toHaveBeenCalledWith(expect.objectContaining({ limit: 2_147_483_647 }));
    expect(repo.createOffer).toHaveBeenCalledTimes(4);
    expect(notifications.notifyDriverNewTask).toHaveBeenCalledTimes(4);
  });
  it('advances to the next round after all offers in a timed-out round expire', async () => {
    const nextDriver = { ...driver, user_id: 'driver-next', distance_km: '3.5' };
    const { service, repo, notifications } = makeService(1, [nextDriver]);
    repo.expireOffersAndFindReadyOrders.mockResolvedValue({
      expiredCount: 3,
      orders: [{ orderId: 'order-1', orderNumber: 'ORD-1', storeId: 'store-1', deliveryArea: 'حي الجامعة' }],
    });
    notifications.notifyDriverNewTask.mockResolvedValue(undefined);

    const expiredCount = await service.cleanupExpiredOffers();

    expect(expiredCount).toBe(3);
    expect(repo.createOffer).toHaveBeenCalledWith(expect.objectContaining({
      orderId: 'order-1', driverId: 'driver-next', roundNumber: 2,
    }));
    expect(notifications.notifyDriverNewTask).toHaveBeenCalledTimes(1);
  });
  it('keeps an offer when its notification is successfully queued', async () => {
    const { service, repo, notifications } = makeService(0);
    notifications.notifyDriverNewTask.mockResolvedValue(undefined);

    const result = await service.dispatchOrder(params);

    expect(repo.removeOffer).not.toHaveBeenCalled();
    expect(result.driversOffered).toBe(1);
  });
  it('does not notify drivers when the order is no longer eligible for offers', async () => {
    const { service, repo, notifications } = makeService(0);
    repo.createOffer.mockResolvedValue(null);

    const result = await service.dispatchOrder(params);

    expect(repo.createOffer).toHaveBeenCalledTimes(1);
    expect(notifications.notifyDriverNewTask).not.toHaveBeenCalled();
    expect(repo.removeOffer).not.toHaveBeenCalled();
    expect(result.driversOffered).toBe(0);
  });


  it('returns an empty result and creates no offers when no eligible drivers exist', async () => {
    const { service, repo, notifications } = makeService(0, []);

    const result = await service.dispatchOrder(params);

    expect(result.driversOffered).toBe(0);
    expect(repo.createOffer).not.toHaveBeenCalled();
    expect(notifications.notifyDriverNewTask).not.toHaveBeenCalled();
  });

  it('cleans up every remaining offer and ready notification after a driver accepts', async () => {
    const { service, repo, notifications } = makeService(0);

    await service.onDriverAccepted('order-1', 'driver-accepted');

    expect(notifications.removeOrderReadyNotifications).toHaveBeenCalledWith('order-1');
    expect(repo.removeAllOffersForOrder).toHaveBeenCalledWith('order-1');
  });

});


describe('DispatchService location-independent dispatch', () => {
  it('dispatches to online drivers even when the store has no GPS coordinates', async () => {
    const driver = { user_id: 'driver-1', full_name: 'Driver', latitude: null, longitude: null, distance_km: '0', rating_avg: 5, availability: 'online' };
    const repo = {
      getStoreInfo: jest.fn().mockResolvedValue({ id: 'store-1', name_ar: 'متجر', latitude: null, longitude: null }),
      getCurrentRound: jest.fn().mockResolvedValue(0),
      getOfferedDriverIds: jest.fn().mockResolvedValue([]),
      findAvailableDrivers: jest.fn().mockResolvedValue([driver]),
      createOffer: jest.fn().mockResolvedValue({ id: 'offer-1' }),
    };
    const notifications = { notifyDriverNewTask: jest.fn().mockResolvedValue(undefined) };
    const service = new DispatchService(repo as any, notifications as any);
    const result = await service.dispatchOrder({ orderId: 'order-1', orderNumber: 'ORD-1', storeId: 'store-1', deliveryArea: 'حي' });
    expect(result.driversOffered).toBe(1);
    expect(repo.findAvailableDrivers).toHaveBeenCalled();
    expect(notifications.notifyDriverNewTask).toHaveBeenCalledWith('driver-1', 'ORD-1', 'متجر', 'حي', null, 30, 'order-1');
  });
});
