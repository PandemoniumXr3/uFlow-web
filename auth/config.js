// PUBLIC values only: the Supabase project URL and the public (publishable) key. Never the service-role / secret key.
// Row-level security makes these safe to publish: the public key can only call register_beta() and submit_feedback(),
// which cannot read anything back (verified against the live project, docs/BETA_RELEASE.md).
window.UFLOW_CLOUD = { url: 'https://tljjfntrvzawptrhyyvn.supabase.co', anonKey: 'sb_publishable_7A9JwygeKBsbJAAmOZAg2A_kdVqOW4J' };
