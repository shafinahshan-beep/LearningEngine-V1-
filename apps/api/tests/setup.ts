// Runs before every test file, before any app module reads the environment.
process.env.NODE_ENV = "test"
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI ?? "mongodb://localhost:27017/course-service-test"
process.env.REDIS_URL ??= "redis://localhost:6381"
process.env.JWT_SECRET = "test-secret-that-is-definitely-longer-than-32-chars"
process.env.JWT_EXPIRES_IN = "1h"
process.env.YOUTUBE_API_KEY = "test-youtube-key"
process.env.TRANSCRIPT_PROVIDERS = "youtube"
process.env.QUEUE_PREFIX = process.env.TEST_QUEUE_PREFIX ?? "test-bull"
process.env.LLM_CONCURRENCY = "2"
process.env.RUN_WORKER = "false"
// Tests must never send real email, whatever .env says.
process.env.SMTP_HOST = ""
process.env.SITE_URL = "http://localhost:5174"
