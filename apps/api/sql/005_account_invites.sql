-- Keep existing names and old invitation links until their owners replace them.
ALTER TABLE friend_profiles ALTER COLUMN handle DROP NOT NULL;
ALTER TABLE friend_profiles ADD COLUMN display_name text
  CHECK (char_length(display_name) BETWEEN 1 AND 40
     AND display_name = btrim(display_name) AND display_name !~ '[@[:cntrl:]]');
GRANT UPDATE (handle, display_name) ON friend_profiles TO gloss_runtime;

-- Each lookup is independent. A friend can see a shared name, never the
-- account's other invitation routes. Email keys are server-keyed digests.
CREATE TABLE friend_invites (
  owner_id uuid NOT NULL REFERENCES friend_profiles ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('link','email')),
  lookup_key text NOT NULL UNIQUE,
  PRIMARY KEY (owner_id,kind),
  CHECK ((kind = 'link' AND lookup_key ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')
     OR (kind = 'email' AND lookup_key ~ '^[a-f0-9]{64}$'))
);

ALTER TABLE friend_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_invites FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE (lookup_key), DELETE ON friend_invites TO gloss_runtime;
CREATE POLICY own_invites ON friend_invites
 USING (owner_id = nullif(current_setting('app.current_user_id',true),'')::uuid);
CREATE POLICY find_invite ON friend_invites FOR SELECT
 USING (nullif(current_setting('app.current_user_id',true),'') IS NOT NULL
   AND lookup_key=current_setting('app.invite_key',true));

ALTER POLICY discover_profile ON friend_profiles USING (
 nullif(current_setting('app.current_user_id',true),'') IS NOT NULL AND (
   EXISTS (SELECT FROM friendships f WHERE user_id IN (f.sender,f.recipient))
   OR (accepts_requests AND (
      handle = current_setting('app.friend_handle',true)
      OR EXISTS (SELECT FROM friend_invites i WHERE i.owner_id=user_id
                 AND i.lookup_key = current_setting('app.invite_key',true))
   ))
 ));
