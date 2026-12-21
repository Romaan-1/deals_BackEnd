-- Міграція 002: приховування акцій і відхилення закладів (вимога 114).
-- Безпечно запускати повторно.
ALTER TABLE promotions
ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE promotions
ADD COLUMN IF NOT EXISTS hidden_reason TEXT;
ALTER TABLE places
ADD COLUMN IF NOT EXISTS rejection_reason TEXT;