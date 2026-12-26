-- Defense in depth: the runtime role can read and append order events,
-- but must never update, delete or truncate the immutable event log.
REVOKE ALL ON TABLE public."CommerceOrderEvent" FROM mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."CommerceOrderEvent" TO mudaala_runtime;

DO $$
BEGIN
  IF has_table_privilege('mudaala_runtime', 'public."CommerceOrderEvent"', 'UPDATE')
     OR has_table_privilege('mudaala_runtime', 'public."CommerceOrderEvent"', 'DELETE')
     OR has_table_privilege('mudaala_runtime', 'public."CommerceOrderEvent"', 'TRUNCATE') THEN
    RAISE EXCEPTION 'mudaala_runtime retains forbidden write privileges on CommerceOrderEvent';
  END IF;
END
$$;
