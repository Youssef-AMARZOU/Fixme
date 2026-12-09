ALTER TABLE users ADD COLUMN avatar_blob_key TEXT;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN reset_token_hash TEXT;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN reset_expires_at INTEGER;
