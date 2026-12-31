CREATE INDEX sessions_device_pages ON sessions(user_id, created_at DESC, id DESC)
  WHERE revoked_at IS NULL AND kind <> 'pair';
DROP INDEX sessions_devices;
