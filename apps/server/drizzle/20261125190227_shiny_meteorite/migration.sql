-- Spec 033 (dev, no data migration): old routine-made suggestions are dropped, not copied.
CREATE TABLE `signals` (
	`id` text PRIMARY KEY,
	`person_id` text NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`at` integer NOT NULL,
	`payload` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `signals_item` UNIQUE(`person_id`,`source`,`kind`,`key`)
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_suggestions` (
	`id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`connector` text NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`source_key` text NOT NULL,
	`signal_id` text,
	`title` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`brief` text DEFAULT '' NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`task_id` text,
	`expires_at` integer,
	`created_at` integer NOT NULL,
	CONSTRAINT `suggestions_owner_item` UNIQUE(`owner_id`,`source`,`source_key`)
);
--> statement-breakpoint
DROP TABLE `suggestions`;--> statement-breakpoint
ALTER TABLE `__new_suggestions` RENAME TO `suggestions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `suggestions_by_owner` ON `suggestions` (`owner_id`,`state`,`created_at`);--> statement-breakpoint
CREATE INDEX `signals_by_person` ON `signals` (`person_id`,`at`);