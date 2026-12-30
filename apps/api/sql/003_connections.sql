ALTER TABLE sessions ADD COLUMN kind text NOT NULL DEFAULT 'legacy'
  CHECK (kind IN ('web','extension','pair','legacy'));
CREATE INDEX sessions_devices ON sessions(user_id,created_at DESC) WHERE revoked_at IS NULL AND kind <> 'pair';
GRANT DELETE ON users TO gloss_runtime;

CREATE TABLE friend_profiles (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z][a-z0-9_]{2,23}$'),
  accepts_requests boolean NOT NULL DEFAULT true
);

CREATE TABLE friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender uuid NOT NULL REFERENCES friend_profiles ON DELETE CASCADE,
  recipient uuid NOT NULL REFERENCES friend_profiles ON DELETE CASCADE,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (sender <> recipient)
);
CREATE UNIQUE INDEX friendship_pair ON friendships (least(sender,recipient),greatest(sender,recipient));
CREATE INDEX friendship_inbox ON friendships (recipient,created_at DESC);
CREATE INDEX friendship_sent ON friendships (sender,created_at DESC);

CREATE TABLE friend_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  friendship_id uuid NOT NULL REFERENCES friendships ON DELETE CASCADE,
  author uuid NOT NULL REFERENCES friend_profiles ON DELETE CASCADE,
  slot text NOT NULL CHECK (slot IN ('today','week','month','trophies','nudge')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object' AND pg_column_size(payload)<2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (friendship_id,author,slot)
);
CREATE INDEX friend_cards_recent ON friend_cards (friendship_id,created_at DESC);

ALTER TABLE friend_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE friendships FORCE ROW LEVEL SECURITY;
ALTER TABLE friend_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_cards FORCE ROW LEVEL SECURITY;

CREATE POLICY own_profile ON friend_profiles
 USING (user_id = nullif(current_setting('app.current_user_id',true),'')::uuid);
CREATE POLICY discover_profile ON friend_profiles FOR SELECT USING (
 nullif(current_setting('app.current_user_id',true),'') IS NOT NULL AND (
 (accepts_requests AND handle = current_setting('app.friend_handle',true))
 OR EXISTS (SELECT FROM friendships f WHERE user_id IN (f.sender,f.recipient))
 ));
CREATE POLICY see_connection ON friendships FOR SELECT
 USING (nullif(current_setting('app.current_user_id',true),'')::uuid IN (sender,recipient));
CREATE POLICY request_friend ON friendships FOR INSERT
 WITH CHECK (sender = nullif(current_setting('app.current_user_id',true),'')::uuid
   AND accepted_at IS NULL AND EXISTS (SELECT FROM friend_profiles WHERE user_id=recipient AND accepts_requests));
CREATE POLICY accept_request ON friendships FOR UPDATE
 USING (recipient = nullif(current_setting('app.current_user_id',true),'')::uuid AND accepted_at IS NULL)
 WITH CHECK (recipient = nullif(current_setting('app.current_user_id',true),'')::uuid AND accepted_at IS NOT NULL);
CREATE POLICY remove_connection ON friendships FOR DELETE
 USING (nullif(current_setting('app.current_user_id',true),'')::uuid IN (sender,recipient));

CREATE POLICY read_shared ON friend_cards FOR SELECT USING (
 EXISTS (SELECT FROM friendships WHERE id=friendship_id AND accepted_at IS NOT NULL));
CREATE POLICY author_controls ON friend_cards
 USING (author = nullif(current_setting('app.current_user_id',true),'')::uuid)
 WITH CHECK (author = nullif(current_setting('app.current_user_id',true),'')::uuid
   AND EXISTS (SELECT FROM friendships WHERE id=friendship_id AND accepted_at IS NOT NULL));

GRANT SELECT, INSERT, UPDATE (accepts_requests) ON friend_profiles TO gloss_runtime;
GRANT SELECT, INSERT, DELETE, UPDATE (accepted_at) ON friendships TO gloss_runtime;
GRANT SELECT, INSERT, DELETE, UPDATE (payload,created_at) ON friend_cards TO gloss_runtime;
