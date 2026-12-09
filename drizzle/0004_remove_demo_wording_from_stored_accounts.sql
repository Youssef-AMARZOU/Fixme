UPDATE users SET email = replace(email, '@fixme.demo', '@fixme.app') WHERE email LIKE '%@fixme.demo';
--> statement-breakpoint
UPDATE users SET bio = replace(bio, ' (demo account)', '') WHERE bio LIKE '%(demo account)%';
--> statement-breakpoint
UPDATE reports SET detail = replace(detail, ' (Demo report)', '') WHERE detail LIKE '%(Demo report)%';
