import { DEFAULT_INK_LIMIT } from "../lib/ink-buffer";
import { sqliteTable, text, integer, real, primaryKey, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const rooms = sqliteTable("rooms", {
  id: text("id").primaryKey(), title: text("title").notNull(),
  inkLimit: integer("ink_limit").notNull().default(DEFAULT_INK_LIMIT),
  fadeSeconds: integer("fade_seconds").notNull().default(8),
  generation: integer("generation").notNull().default(0),
  minRevision: integer("min_revision").notNull().default(0),
  revision: integer("revision").notNull().default(0), created: integer("created").notNull(),
});
export const items = sqliteTable("items", {
  room: text("room").notNull(), id: text("id").notNull(), kind: text("kind").notNull(),
  payload: text("payload").notNull(), points: integer("points").notNull().default(0),
  created: integer("created").notNull(), version: integer("version").notNull(),
  fading: integer("fading"), deleted: integer("deleted").notNull().default(0), deletedAt: integer("deleted_at"),
}, t => [primaryKey({columns:[t.room,t.id]}), index("items_room_version").on(t.room,t.version)]);
export const presence = sqliteTable("presence", {
  room: text("room").notNull(), id: text("id").notNull(), name: text("name").notNull(),
  color: text("color").notNull(), x: real("x"), y: real("y"), preview: text("preview"), seen: integer("seen").notNull(),
}, t => [primaryKey({columns:[t.room,t.id]}), index("presence_room_seen").on(t.room,t.seen)]);

export const signals = sqliteTable("signals", {
 seq: integer("seq").primaryKey({autoIncrement:true}), room: text("room").notNull(),
 sender: text("sender").notNull(), recipient: text("recipient").notNull(),
 messageId: text("message_id").notNull(), payload: text("payload").notNull(), created: integer("created").notNull(),
}, t=>[uniqueIndex("signals_message_id").on(t.messageId),index("signals_inbox").on(t.room,t.recipient,t.seq)]);

export const assets = sqliteTable("assets", {
 room:text("room").notNull(),id:text("id").notNull(),orphanedAt:integer("orphaned_at"),pending:integer("pending").notNull().default(0),mime:text("mime").notNull(),width:integer("width").notNull(),height:integer("height").notNull(),bytes:integer("bytes").notNull(),created:integer("created").notNull(),
},t=>[primaryKey({columns:[t.room,t.id]})]);

export const boardOperations=sqliteTable("board_operations",{
 room:text("room").notNull(),id:text("id").notNull(),nonce:text("nonce").notNull(),
 motion:text("motion"),requestHash:text("request_hash"),revision:integer("revision"),created:integer("created").notNull(),
},t=>[primaryKey({columns:[t.room,t.id]}),index("operations_room_revision").on(t.room,t.revision),index("operations_created").on(t.created)]);

export const accessAttempts=sqliteTable("access_attempts",{
 key:text("key").primaryKey(),windowStart:integer("window_start").notNull(),used:integer("used").notNull(),
});
