-- A package may be just a price (no food listed): the length check still applies when food is given.
alter table packages alter column food drop not null;
