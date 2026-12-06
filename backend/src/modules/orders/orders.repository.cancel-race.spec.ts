import { OrdersRepository } from './orders.repository';

describe('OrdersRepository.cancelByCustomer', () => {
  it('rechecks cancellation permission after locking the order row', async () => {
    const client = {
      query: jest.fn().mockResolvedValueOnce({
        rows: [{ status: 'driverAssigned' }],
        rowCount: 1,
      }),
    };
    const db = {
      transaction: jest.fn(async (work: (tx: typeof client) => Promise<unknown>) =>
        work(client),
      ),
    };
    const repository = new OrdersRepository(db as any);

    await expect(
      repository.cancelByCustomer(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        'customer_changed_mind',
        null,
      ),
    ).rejects.toThrow('Cannot transition from "driverAssigned" to "cancelled_by_customer"');

    // No UPDATE or history insert may run after the locked row is found in a non-cancellable state.
    expect(client.query).toHaveBeenCalledTimes(1);
  });
});
