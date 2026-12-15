CREATE TABLE `artifact_refs` (
	`from_artifact` text NOT NULL,
	`to_artifact` text NOT NULL,
	`target_kind` text,
	`target_id` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_artifact_refs_from_artifact_artifacts_id_fk` FOREIGN KEY (`from_artifact`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `artifact_refs_by_to` ON `artifact_refs` (`to_artifact`);--> statement-breakpoint
CREATE INDEX `artifact_refs_by_from` ON `artifact_refs` (`from_artifact`);