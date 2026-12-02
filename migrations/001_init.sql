CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext UNIQUE NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE settings (
  id smallint PRIMARY KEY CHECK (id = 1),
  disclosure_default_text text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO settings (id, disclosure_default_text)
VALUES (
  1,
  'This link may earn a commission. If you continue, you will visit a third-party page, and we may be paid when you buy or sign up there.'
);

CREATE TABLE links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('redirect', 'rotator')),
  redirect_status smallint NOT NULL DEFAULT 302 CHECK (redirect_status IN (301, 302)),
  rotation_mode text CHECK (rotation_mode IN ('round_robin', 'weighted', 'split_test')),
  fallback_url text,
  disclosure_enabled boolean NOT NULL DEFAULT false,
  disclosure_text text,
  network_warning_ack boolean NOT NULL DEFAULT false,
  bot_filter_enabled boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  rr_cursor integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT links_slug_shape CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])$'),
  CONSTRAINT links_mode_shape CHECK (
    (type = 'redirect' AND rotation_mode IS NULL)
    OR (type = 'rotator' AND rotation_mode IS NOT NULL AND fallback_url IS NOT NULL)
  )
);

CREATE TABLE link_destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES links (id) ON DELETE CASCADE,
  label text,
  url text NOT NULL,
  weight integer NOT NULL DEFAULT 1 CHECK (weight >= 1),
  click_cap integer CHECK (click_cap IS NULL OR click_cap >= 1),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX link_destinations_link_id_idx ON link_destinations (link_id, sort_order);

CREATE TABLE clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES links (id) ON DELETE CASCADE,
  destination_id uuid REFERENCES link_destinations (id) ON DELETE SET NULL,
  used_fallback boolean NOT NULL DEFAULT false,
  ts timestamptz NOT NULL DEFAULT now(),
  country text,
  city text,
  region text,
  referrer text,
  referrer_host text,
  device text,
  browser text,
  os text,
  user_agent text,
  ip_hash text,
  visitor_key text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,
  subid1 text,
  subid2 text,
  subid3 text,
  subid4 text,
  subid5 text,
  is_unique boolean NOT NULL,
  is_bot boolean NOT NULL,
  converted boolean NOT NULL DEFAULT false,
  revenue numeric(12, 2) NOT NULL DEFAULT 0 CHECK (revenue >= 0)
);

CREATE INDEX clicks_link_ts_idx ON clicks (link_id, ts DESC);
CREATE INDEX clicks_ts_idx ON clicks (ts DESC);
CREATE INDEX clicks_visitor_idx ON clicks (visitor_key, link_id, ts);
CREATE INDEX clicks_referrer_idx ON clicks (referrer_host, ts);
CREATE INDEX clicks_country_idx ON clicks (country, ts);
CREATE INDEX clicks_bot_idx ON clicks (is_bot, ts);

CREATE TABLE conversions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  click_id uuid NOT NULL REFERENCES clicks (id) ON DELETE CASCADE,
  link_id uuid NOT NULL REFERENCES links (id) ON DELETE CASCADE,
  ts timestamptz NOT NULL DEFAULT now(),
  revenue numeric(12, 2) NOT NULL DEFAULT 0 CHECK (revenue >= 0),
  source text NOT NULL CHECK (source IN ('pixel', 'postback')),
  txid text
);

CREATE UNIQUE INDEX conversions_txid_uq ON conversions (txid) WHERE txid IS NOT NULL;
CREATE UNIQUE INDEX conversions_pixel_uq ON conversions (click_id) WHERE source = 'pixel';
CREATE INDEX conversions_click_idx ON conversions (click_id);
CREATE INDEX conversions_link_idx ON conversions (link_id, ts DESC);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  csrf_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE login_attempts (
  id bigserial PRIMARY KEY,
  ip_hash text NOT NULL,
  ts timestamptz NOT NULL DEFAULT now(),
  succeeded boolean NOT NULL
);

CREATE INDEX login_attempts_ip_ts_idx ON login_attempts (ip_hash, ts DESC);
