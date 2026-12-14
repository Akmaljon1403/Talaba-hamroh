DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'admins_role_allowed_check'
       AND conrelid = 'admins'::regclass
  ) THEN
    ALTER TABLE admins
      ADD CONSTRAINT admins_role_allowed_check
      CHECK (role IN ('admin', 'moderator', 'viewer')) NOT VALID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_admins_role
  ON admins (role);
