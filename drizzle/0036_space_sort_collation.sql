-- Folders and lists inside spaces (ADR 018) are now reordered by drag & drop (Sprint 11c): their
-- fractional sort keys must compare byte-wise like the others (0003).
ALTER TABLE "space_folder" ALTER COLUMN "sort" TYPE text COLLATE "C";
--> statement-breakpoint
ALTER TABLE "task_list" ALTER COLUMN "sort" TYPE text COLLATE "C";
