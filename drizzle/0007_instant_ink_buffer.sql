-- The old schema did not distinguish a manually selected 20000 from the default.
ALTER TABLE rooms ADD COLUMN next_ink_limit integer DEFAULT 40000 NOT NULL;--> statement-breakpoint
UPDATE rooms SET next_ink_limit=ink_limit WHERE ink_limit<>20000;--> statement-breakpoint
UPDATE rooms SET revision=revision+1 WHERE ink_limit=20000 OR EXISTS (
  SELECT 1 FROM items WHERE room=rooms.id AND deleted=0 AND points>0 AND fading IS NOT NULL
);--> statement-breakpoint
-- Finish previously scheduled evictions, retaining small deletion markers for sync.
UPDATE items SET deleted=1,deleted_at=unixepoch()*1000,points=0,payload='{}',fading=NULL,
  version=(SELECT revision FROM rooms WHERE id=items.room)
WHERE deleted=0 AND points>0 AND fading IS NOT NULL;--> statement-breakpoint
ALTER TABLE rooms DROP COLUMN ink_limit;--> statement-breakpoint
ALTER TABLE rooms RENAME COLUMN next_ink_limit TO ink_limit;
