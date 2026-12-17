CREATE TABLE `artifact_links` (
	`id` text PRIMARY KEY,
	`artifact_id` text NOT NULL,
	`token_hash` text NOT NULL UNIQUE,
	`version` integer,
	`password_hash` text,
	`expires_at` integer,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	`uses` integer DEFAULT 0 NOT NULL,
	`last_used_at` integer,
	CONSTRAINT `fk_artifact_links_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `artifact_links_by_artifact` ON `artifact_links` (`artifact_id`);