import 'reflect-metadata';

// Keep controller metadata tests isolated from Passport's runtime ESM dependency.
jest.mock('../../auth/guards/jwt-auth.guard', () => ({ JwtAuthGuard: class JwtAuthGuard {} }));
jest.mock('../../auth/guards/permissions.guard', () => ({ PermissionsGuard: class PermissionsGuard {} }));
jest.mock('../../auth/guards/customer-role.guard', () => ({ CustomerRoleGuard: class CustomerRoleGuard {} }));
import { PERMISSIONS_KEY } from '../../auth/decorators/require-permission.decorator';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { CustomerRoleGuard } from '../../auth/guards/customer-role.guard';
import { LoyaltyController } from './loyalty.controller';
import { ReferralController } from '../referral/referral.controller';

describe('customer rewards API permissions', () => {
  it('requires customer read permission for loyalty balance, transactions and rewards', () => {
    const methods: Array<keyof LoyaltyController> = ['balance', 'myTx', 'rewards'];
    for (const method of methods) {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, LoyaltyController.prototype[method]))
        .toEqual(['loyalty.read_own']);
    }
  });

  it('requires customer redemption permission for redeeming rewards', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, LoyaltyController.prototype.redeem))
      .toEqual(['loyalty.redeem_own']);
  });

  it('requires customer referral permission for all referral self-service endpoints', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, ReferralController))
      .toEqual(['referrals.manage_own']);
  });

  it('applies strict customer-role checks to loyalty self-service routes only', () => {
    const methods: Array<keyof LoyaltyController> = ['balance', 'myTx', 'rewards', 'redeem'];
    for (const method of methods) {
      expect(Reflect.getMetadata(GUARDS_METADATA, LoyaltyController.prototype[method]))
        .toContain(CustomerRoleGuard);
    }
    expect(Reflect.getMetadata(GUARDS_METADATA, LoyaltyController.prototype.createReward) || [])
      .not.toContain(CustomerRoleGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, LoyaltyController.prototype.adjust) || [])
      .not.toContain(CustomerRoleGuard);
  });

  it('applies strict customer-role checks to every referral self-service route', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, ReferralController)).toContain(CustomerRoleGuard);
  });

  it('keeps administrative reward actions behind settings.manage', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, LoyaltyController.prototype.createReward))
      .toEqual(['settings.manage']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, LoyaltyController.prototype.adjust))
      .toEqual(['settings.manage']);
  });
});
