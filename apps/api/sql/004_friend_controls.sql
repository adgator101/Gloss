ALTER TABLE friend_profiles ADD COLUMN accepts_nudges boolean NOT NULL DEFAULT true;
GRANT UPDATE (accepts_nudges) ON friend_profiles TO gloss_runtime;

CREATE INDEX incoming_requests ON friendships (recipient,created_at DESC,id DESC)
  WHERE accepted_at IS NULL;

CREATE TABLE friend_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES friend_profiles ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES friend_profiles ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id,blocked_id),
  CHECK (owner_id <> blocked_id)
);
CREATE INDEX block_list ON friend_blocks (owner_id,created_at DESC,id DESC);
CREATE INDEX blocked_profile ON friend_blocks (blocked_id);

ALTER TABLE friend_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_blocks FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON friend_blocks TO gloss_runtime;

CREATE POLICY manage_blocks ON friend_blocks
 USING (owner_id = nullif(current_setting('app.current_user_id',true),'')::uuid)
 WITH CHECK (owner_id = nullif(current_setting('app.current_user_id',true),'')::uuid
   AND EXISTS (SELECT FROM friendships f
      WHERE (f.sender=owner_id AND f.recipient=blocked_id)
         OR (f.sender=blocked_id AND f.recipient=owner_id)));

-- An invitation checks just its target. Only the blocker can browse the list.
CREATE POLICY invitation_block ON friend_blocks FOR SELECT
 USING (blocked_id = nullif(current_setting('app.current_user_id',true),'')::uuid
   AND owner_id = nullif(current_setting('app.friend_target',true),'')::uuid);
CREATE POLICY allow_unblocked ON friendships AS RESTRICTIVE FOR INSERT
 WITH CHECK (recipient = nullif(current_setting('app.friend_target',true),'')::uuid
   AND NOT EXISTS (SELECT FROM friend_blocks
      WHERE (owner_id=sender AND blocked_id=recipient)
         OR (owner_id=recipient AND blocked_id=sender)));

CREATE POLICY view_blocked_handle ON friend_profiles FOR SELECT
 USING (EXISTS (SELECT FROM friend_blocks
    WHERE owner_id = nullif(current_setting('app.current_user_id',true),'')::uuid
      AND blocked_id=user_id));
