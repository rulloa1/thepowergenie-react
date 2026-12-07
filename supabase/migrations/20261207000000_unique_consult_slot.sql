-- One website consult per slot. saveLead checks availability and then inserts,
-- so two visitors posting the same slot at once could both be confirmed.
-- With this index the second insert gets 409 and saveLead answers
-- "That time was just taken".
-- If this fails, two existing rows already share an appointment_date:
-- clear one of them first.
create unique index if not exists powergenie_customers_appointment_date_key
  on public.powergenie_customers (appointment_date)
  where appointment_date is not null;
