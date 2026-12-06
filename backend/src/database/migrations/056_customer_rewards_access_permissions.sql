-- 056: Restrict customer loyalty and referral endpoints to customer accounts.
-- Additive RBAC migration; existing roles and grants are preserved.

INSERT INTO permissions (code, description) VALUES
  ('loyalty.read_own', 'View own loyalty balance, transactions and rewards'),
  ('loyalty.redeem_own', 'Redeem rewards using own loyalty points'),
  ('referrals.manage_own', 'View and apply own customer referral codes')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'loyalty.read_own',
  'loyalty.redeem_own',
  'referrals.manage_own'
)
WHERE r.code = 'customer'
ON CONFLICT DO NOTHING;
