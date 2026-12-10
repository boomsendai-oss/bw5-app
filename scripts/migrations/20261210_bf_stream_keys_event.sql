-- 視聴キーにどの回のキーか(bf6 / bf7)を持たせる。2026-12-10
-- Cloudflareのライブ入力を回をまたいで使い回すため、vol.6のキーでvol.7を見られないよう回で照合する。
-- 既存のキー(vol.6分)は既定値 'bf6' になる。列の追加だけで、既存データは変えない。
ALTER TABLE bf_stream_keys ADD COLUMN event TEXT NOT NULL DEFAULT 'bf6';
CREATE INDEX IF NOT EXISTS idx_bf_stream_keys_event_order ON bf_stream_keys (event, order_id);
