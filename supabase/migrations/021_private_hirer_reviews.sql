create table public.hirer_reviews(
 booking_id uuid primary key references public.bookings(id),
 reviewer_id uuid not null references public.users(id),
 hirer_id uuid not null references public.users(id),
 rating smallint not null check(rating between 1 and 3),
 tags text[] not null default '{}',comment text,created_at timestamptz not null default now()
);
alter table public.hirer_reviews enable row level security;
revoke all on public.hirer_reviews from public,anon,authenticated;
grant select,insert,update,delete on public.hirer_reviews to service_role;
