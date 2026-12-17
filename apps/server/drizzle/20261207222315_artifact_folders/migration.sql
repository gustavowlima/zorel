CREATE TABLE `artifact_folder_shares` (
	`folder_id` text NOT NULL,
	`subject` text NOT NULL,
	`subject_id` text NOT NULL,
	`level` text NOT NULL,
	CONSTRAINT `artifact_folder_shares_pk` PRIMARY KEY(`folder_id`, `subject`, `subject_id`),
	CONSTRAINT `fk_artifact_folder_shares_folder_id_artifact_folders_id_fk` FOREIGN KEY (`folder_id`) REFERENCES `artifact_folders`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `artifact_folders` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`parent_id` text,
	`created_by` text NOT NULL,
	`workspace_level` text DEFAULT 'none' NOT NULL,
	`agents_level` text DEFAULT 'none' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `artifacts` ADD `folder_id` text;--> statement-breakpoint
CREATE INDEX `artifact_folders_by_parent` ON `artifact_folders` (`parent_id`);--> statement-breakpoint
CREATE INDEX `artifacts_by_folder` ON `artifacts` (`folder_id`);