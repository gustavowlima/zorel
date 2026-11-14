ALTER TABLE `pairing_codes` ADD `role` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_pairing_codes` (
	`hash` text PRIMARY KEY,
	`person_id` text,
	`role` text,
	`expires_at` integer NOT NULL,
	`used` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_pairing_codes`(`hash`, `person_id`, `expires_at`, `used`) SELECT `hash`, `person_id`, `expires_at`, `used` FROM `pairing_codes`;--> statement-breakpoint
DROP TABLE `pairing_codes`;--> statement-breakpoint
ALTER TABLE `__new_pairing_codes` RENAME TO `pairing_codes`;--> statement-breakpoint
PRAGMA foreign_keys=ON;