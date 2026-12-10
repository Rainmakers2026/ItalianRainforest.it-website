// The download pipeline stays fully tested while the public site has downloads blocked
// (src/lib/features.ts): every test runs with downloads on, except tests/downloads-blocked.test.ts,
// which switches them off and checks the shipped state.
process.env.NEXT_PUBLIC_DOWNLOADS_ENABLED = 'true';
