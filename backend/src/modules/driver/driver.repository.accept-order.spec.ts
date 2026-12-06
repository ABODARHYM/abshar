import { DriverRepository } from './driver.repository';

describe('DriverRepository.acceptOrder combined eligibility guards', () => {
  const orderId = '11111111-1111-4111-8111-111111111111';
  const driverId = '22222222-2222-4222-8222-222222222222';

  function makeRepository(responses: Array<{ rows?: any[]; rowCount?: number }>) {
    const client = {
      query: jest.fn().mockImplementation(async () => responses.shift() ?? { rows: [], rowCount: 0 }),
    };
    const db = {
      transaction: jest.fn(async (work: (tx: typeof client) => Promise<unknown>) => work(client)),
    };
    return { repository: new DriverRepository(db as any), client };
  }

  const order = { status: 'ready', driver_id: null, store_id: 'store-1' };
  const driver = { status: 'active', availability: 'online' };
  const inRange = { eligible: 1 };

  it('rejects a busy driver before checking or assigning an order', async () => {
    const { repository, client } = makeRepository([
      { rows: [order], rowCount: 1 },
      { rows: [{ ...driver, availability: 'busy' }], rowCount: 1 },
    ]);

    await expect(repository.acceptOrder(orderId, driverId)).resolves.toBeNull();
    expect(client.query).toHaveBeenCalledTimes(2);
  });

  it('rejects an online driver who already has an active order', async () => {
    const { repository, client } = makeRepository([
      { rows: [order], rowCount: 1 },
      { rows: [driver], rowCount: 1 },
      { rows: [{ id: 'active-order' }], rowCount: 1 },
    ]);

    await expect(repository.acceptOrder(orderId, driverId)).resolves.toBeNull();
    expect(client.query).toHaveBeenCalledTimes(3);
    expect(String(client.query.mock.calls[2][0])).toContain("'driverAssigned'");
  });

  it('rejects an otherwise eligible driver when outside the 30 km dispatch radius or GPS is stale', async () => {
    const { repository, client } = makeRepository([
      { rows: [order], rowCount: 1 },
      { rows: [driver], rowCount: 1 },
      { rows: [], rowCount: 0 },
      { rows: [], rowCount: 0 },
    ]);

    await expect(repository.acceptOrder(orderId, driverId)).resolves.toBeNull();
    expect(client.query).toHaveBeenCalledTimes(4);
    const distanceSql = String(client.query.mock.calls[3][0]);
    expect(distanceSql).toContain("last_location_at >= now() - interval '15 minutes'");
    expect(distanceSql).toContain(') <= 30');
  });

  it('accepts only when there is no active job and the driver is within the dispatch radius', async () => {
    const { repository, client } = makeRepository([
      { rows: [order], rowCount: 1 },
      { rows: [driver], rowCount: 1 },
      { rows: [], rowCount: 0 },
      { rows: [inRange], rowCount: 1 },
      { rows: [{ id: orderId, status: 'driverAssigned' }], rowCount: 1 },
      { rows: [], rowCount: 1 },
      { rows: [], rowCount: 1 },
      { rows: [], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);

    await expect(repository.acceptOrder(orderId, driverId)).resolves.toMatchObject({ id: orderId });
    expect(client.query).toHaveBeenCalledTimes(9);
    expect(String(client.query.mock.calls[2][0])).toContain('FROM orders');
    expect(String(client.query.mock.calls[3][0])).toContain(') <= 30');
    expect(String(client.query.mock.calls[6][0])).toContain("availability = 'busy'");
  });
});

describe('DriverRepository.transitionOrderStatus driver cancellation cleanup', () => {
  it('returns the driver to online after a permitted pre-pickup cancellation', async () => {
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({
          rows: [{ status: 'driverAssigned', driver_id: '22222222-2222-4222-8222-222222222222' }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ id: '11111111-1111-4111-8111-111111111111', status: 'cancelled_by_driver' }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }),
    };
    const db = {
      transaction: jest.fn(async (work: (tx: typeof client) => Promise<unknown>) => work(client)),
    };
    const repository = new DriverRepository(db as any);

    await repository.transitionOrderStatus(
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      ['driverAssigned'],
      'cancelled_by_driver',
      'اعتذار المندوب',
      { actor: 'driver', reasonCode: 'driver_unavailable' },
    );

    expect(client.query).toHaveBeenCalledTimes(4);
    expect(String(client.query.mock.calls[3][0])).toContain("availability = 'online'");
  });
});
