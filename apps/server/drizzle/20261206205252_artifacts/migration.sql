CREATE TABLE `artifact_shares` (
	`artifact_id` text NOT NULL,
	`subject` text NOT NULL,
	`subject_id` text NOT NULL,
	`level` text NOT NULL,
	CONSTRAINT `artifact_shares_pk` PRIMARY KEY(`artifact_id`, `subject`, `subject_id`),
	CONSTRAINT `fk_artifact_shares_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `artifact_versions` (
	`artifact_id` text NOT NULL,
	`n` integer NOT NULL,
	`name` text,
	`storage` text NOT NULL,
	`blob_key` text NOT NULL,
	`content_type` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`author_type` text NOT NULL,
	`author_id` text NOT NULL,
	`run_id` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `artifact_versions_pk` PRIMARY KEY(`artifact_id`, `n`),
	CONSTRAINT `fk_artifact_versions_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `artifacts` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text NOT NULL,
	`chat_id` text,
	`project_id` text,
	`source` text NOT NULL,
	`ref` text DEFAULT '' NOT NULL,
	`current_version` integer DEFAULT 0 NOT NULL,
	`trashed_at` integer,
	`thumb_key` text,
	`workspace_level` text DEFAULT 'none' NOT NULL,
	`agents_level` text DEFAULT 'none' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `live_state` (
	`artifact_id` text PRIMARY KEY,
	`state` blob NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_live_state_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `live_updates` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`artifact_id` text NOT NULL,
	`update` blob NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_live_updates_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `artifacts_by_updated` ON `artifacts` (`trashed_at`,`updated_at`);--> statement-breakpoint
CREATE INDEX `artifacts_by_chat` ON `artifacts` (`chat_id`);--> statement-breakpoint
CREATE INDEX `artifacts_by_owner` ON `artifacts` (`owner_type`,`owner_id`);--> statement-breakpoint
CREATE INDEX `artifacts_by_source` ON `artifacts` (`source`,`ref`);--> statement-breakpoint
CREATE INDEX `live_updates_by_artifact` ON `live_updates` (`artifact_id`,`id`);