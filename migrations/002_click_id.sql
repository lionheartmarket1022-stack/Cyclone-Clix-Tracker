-- Click-id passthrough. Idempotent so scripts/migrate.mjs can re-run it.

ALTER TABLE links ADD COLUMN IF NOT EXISTS pass_click_id boolean NOT NULL DEFAULT false;
ALTER TABLE links ADD COLUMN IF NOT EXISTS click_id_param text NOT NULL DEFAULT 'cid';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'links_click_id_param_shape') THEN
    ALTER TABLE links ADD CONSTRAINT links_click_id_param_shape
      CHECK (click_id_param ~ '^[A-Za-z0-9_-]{1,32}$');
  END IF;
END $$;

ALTER TABLE clicks ADD COLUMN IF NOT EXISTS public_id text;

UPDATE clicks
SET public_id = substr(md5(id::text), 1, 16)
WHERE public_id IS NULL;

ALTER TABLE clicks ALTER COLUMN public_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clicks_public_id_shape') THEN
    ALTER TABLE clicks ADD CONSTRAINT clicks_public_id_shape
      CHECK (public_id ~ '^[A-Za-z0-9]{1,24}$');
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS clicks_public_id_uq ON clicks (public_id);
