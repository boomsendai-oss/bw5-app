INSERT OR IGNORE INTO recital_events (event_key, title, show_date, rehearsal_date, venue, is_test, created_at) VALUES ('bw6', 'BOOM WOP vol.6', '2027-04-11', '2027-04-10', '若林区文化センター', 0, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT OR IGNORE INTO recital_settings (event_key, key, value, created_at) VALUES ('bw6', 'suspended', '1', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT OR IGNORE INTO recital_settings (event_key, key, value, created_at) VALUES ('bw6', 'stripe_mode', 'live', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT OR IGNORE INTO recital_settings (event_key, key, value, created_at) VALUES ('bw6', 'mail_bcc_staff', '0', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT OR IGNORE INTO recital_settings (event_key, key, value, created_at) VALUES ('bw6', 'pay_due', '2027-01-31', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT OR IGNORE INTO recital_settings (event_key, key, value, created_at) VALUES ('bw6', 'bank_audit_on', '2027-02-07', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT OR IGNORE INTO recital_settings (event_key, key, value, created_at) VALUES ('bw6', 'roster_fix_on', '2027-02-08', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO recital_fee_rules (event_key, payer_role, item_code, nth_from, nth_to, unit_amount, qty, label, is_tentative, sort_order, created_at)
SELECT 'bw6', r.payer_role, r.item_code, r.nth_from, r.nth_to, r.unit_amount, r.qty, r.label, 0, r.sort_order, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM (
  SELECT 'first' AS payer_role, 'base' AS item_code, 1 AS nth_from, 1 AS nth_to, 16000 AS unit_amount, 1 AS qty, '出演料（本体）' AS label, 1 AS sort_order
  UNION ALL SELECT 'first', 'tshirt', 1, 1, 3000, 1, 'Tシャツ', 2
  UNION ALL SELECT 'first', 'coop_ticket', 1, 1, 2500, 3, '協力チケット3枚', 3
  UNION ALL SELECT 'first', 'add_work', 2, 2, 6000, 1, '2作品目', 4
  UNION ALL SELECT 'first', 'add_work', 3, NULL, 3000, 1, '3作品目から（1作品ごと）', 5
  UNION ALL SELECT 'family', 'base', 1, 1, 5000, 1, 'ご家族の参加費', 6
  UNION ALL SELECT 'family', 'tshirt', 1, 1, 3000, 1, 'Tシャツ', 7
  UNION ALL SELECT 'family', 'add_work', 2, NULL, 3000, 1, '2作品目から（1作品ごと）', 8
) AS r
WHERE NOT EXISTS (SELECT 1 FROM recital_fee_rules WHERE event_key = 'bw6');
