CREATE TABLE `suggestions` (
	`id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`connector` text NOT NULL,
	`source_key` text NOT NULL,
	`title` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`routine_id` text,
	`task_id` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `suggestions_owner_item` UNIQUE(`owner_id`,`connector`,`source_key`)
);
--> statement-breakpoint
CREATE INDEX `suggestions_by_owner` ON `suggestions` (`owner_id`,`state`,`created_at`);