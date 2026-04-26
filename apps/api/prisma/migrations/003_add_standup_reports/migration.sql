CREATE TABLE IF NOT EXISTS standup_reports (
  id         UUID        NOT NULL DEFAULT uuid_generate_v4(),
  user_id    UUID        NOT NULL,
  org_id     UUID        NOT NULL,
  content    TEXT        NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT standup_reports_pkey PRIMARY KEY (id),
  CONSTRAINT standup_reports_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT standup_reports_org_fk  FOREIGN KEY (org_id)  REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS standup_reports_user_created_idx ON standup_reports (user_id, created_at DESC);
