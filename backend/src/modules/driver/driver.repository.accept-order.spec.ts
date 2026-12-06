import { DriverRepository } from './driver.repository';

describe('DriverRepository.acceptOrder single-active-job guard', () => {
  const orderId = '11111111-1111-4111-8111-111111111111';
  const driverId = '22222222-2222-4222-8222-222222222222';

  function repositoryWithClient(client: { query: jest.Mock }) {
    const db = {
      transaction: jest.fn(async (work: (tx: typeof client) => Promise<unknown>) =>
        work(client),
      ),
    };
    return new DriverRepository(db as any);
  }

  it('does not allow a busy driver to accept another order', async () => {
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({
          rows: [{ status: 'ready', driver_id: null }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ status: 'active', availability: 'busy' }],
          rowCount: 1,
        }),
    };
    const repository = repositoryWithClient(client);

    await expect(repository.acceptOrder(orderId, driverId)).resolves.toBeNull();
    expect(client.query).toHaveBeenCalledTimes(2);
  });

  it('does not allow an online driver with an existing active order to accept another', async () => {
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({
          rows: [{ status: 'ready', driver_id: null }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ status: 'active', availability: 'online' }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ id: '33333333-3333-4333-8333-333333333333' }],
          rowCount: 1,
        }),
    };
    const repository = repositoryWithClient(client);

    await expect(repository.acceptOrder(orderId, driverId)).resolves.toBeNull();
    expect(client.query).toHaveBeenCalledTimes(3);
    expect(client.query.mock.calls[2][0]).toContain("'driverAssigned'");
  });
});
