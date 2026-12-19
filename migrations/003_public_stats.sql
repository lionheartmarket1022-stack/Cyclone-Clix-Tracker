-- Read-only client stats links. Safe to re-run.
ALTER TABLE links
  ADD COLUMN IF NOT EXISTS public_stats_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE links
  ADD COLUMN IF NOT EXISTS public_stats_token text;

CREATE UNIQUE INDEX IF NOT EXISTS links_public_stats_token_uq
  ON links (public_stats_token);
