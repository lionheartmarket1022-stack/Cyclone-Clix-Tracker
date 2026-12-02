process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "postgres://ubuntu:cct@127.0.0.1:5432/cct_test";
process.env.SESSION_SECRET = "test-session-secret-value";
process.env.IP_HASH_SECRET = "test-ip-hash-secret-value";
process.env.POSTBACK_SECRET = "test-postback-secret";
process.env.ADMIN_EMAIL = "owner@example.com";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.BCRYPT_ROUNDS = "4";
process.env.APP_URL = "https://tracker.example";
