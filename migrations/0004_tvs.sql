-- Several TVs per account: each paired TV is a row with its own name and session. The phone still has one slot on users.
create table tvs (
  id integer primary key autoincrement, -- never reused: a phone may still remember an unpaired TV's id
  user_id integer not null references users (id),
  name text not null,
  session text not null unique, -- SHA-256 of the TV's token
  paired_at integer not null,
  last_seen integer
);
create index tvs_user on tvs (user_id);

-- The TV each account had moves over, keeping its session, so it stays signed in.
insert into tvs (user_id, name, session, paired_at, last_seen)
  select id, 'TV', tv_session, coalesce(paired_at, created_at), paired_at from users where tv_session is not null;
alter table users drop column tv_session;
alter table users drop column paired_at;

-- The name the phone gave the TV when approving it.
alter table pairings add column tv_name text;
