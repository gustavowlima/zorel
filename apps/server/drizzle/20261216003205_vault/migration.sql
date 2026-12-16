CREATE TABLE `vault_items` (
	`id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`origin` text NOT NULL,
	`username` text NOT NULL,
	`agent_ids` text DEFAULT '[]' NOT NULL,
	`unattended` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`last_used_at` integer
);
--> statement-breakpoint
CREATE INDEX `vault_by_owner` ON `vault_items` (`owner_id`);