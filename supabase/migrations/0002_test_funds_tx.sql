-- The hash of the test money payment, saved before it is sent. It tells a later try whether the money arrived.
alter table profiles add column test_funds_tx text;
-- These claims are from before hashes were kept. 'paid' means they are never sent again.
update profiles set test_funds_tx = 'paid' where test_funds_at is not null;
