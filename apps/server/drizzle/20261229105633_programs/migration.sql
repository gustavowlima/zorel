CREATE TABLE `programs` (
	`id` text PRIMARY KEY,
	`person_id` text NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`write` integer NOT NULL,
	`expires_at` integer,
	`created_at` integer NOT NULL,
	`last_used_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `programs_by_token` ON `programs` (`token_hash`);--> statement-breakpoint
CREATE INDEX `programs_by_person` ON `programs` (`person_id`);