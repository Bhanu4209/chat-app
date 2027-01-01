-- Use an empty Neon database. These statements can run again on restart.
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY, username text NOT NULL, password_hash text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_login ON users(lower(username));
CREATE TABLE IF NOT EXISTS private_messages (
  id serial PRIMARY KEY, sender_id int REFERENCES users NOT NULL,
  receiver_id int REFERENCES users NOT NULL, message text NOT NULL,
  created_at bigint NOT NULL, CHECK (sender_id <> receiver_id)
);
CREATE INDEX IF NOT EXISTS dm_lookup ON private_messages(sender_id,receiver_id,id);
CREATE TABLE IF NOT EXISTS chat_groups (
  id serial PRIMARY KEY, group_name text NOT NULL, created_by int REFERENCES users NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id int REFERENCES chat_groups ON DELETE CASCADE,
  user_id int REFERENCES users, role text NOT NULL CHECK(role IN ('admin','member')),
  PRIMARY KEY(group_id,user_id)
);
CREATE INDEX IF NOT EXISTS member_lookup ON group_members(user_id,group_id);
CREATE TABLE IF NOT EXISTS group_messages (
  id serial PRIMARY KEY, group_id int REFERENCES chat_groups ON DELETE CASCADE NOT NULL,
  sender_id int REFERENCES users NOT NULL, message text NOT NULL, created_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS group_lookup ON group_messages(group_id,id);
CREATE TABLE IF NOT EXISTS "session" (sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamp NOT NULL);
CREATE INDEX IF NOT EXISTS session_expiry ON "session"(expire);
DELETE FROM "session" WHERE expire < now();
