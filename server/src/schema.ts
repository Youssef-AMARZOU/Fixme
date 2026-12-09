import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["customer", "technician", "admin"] }).notNull(),
  phone: text("phone").notNull().default(""),
  location: text("location").notNull().default(""),
  bio: text("bio").notNull().default(""),
  specialties: text("specialties").notNull().default(""),
  verified: integer("verified").notNull().default(0),
  suspended: integer("suspended").notNull().default(0),
  lat: real("lat"),
  lng: real("lng"),
  avatarBlobKey: text("avatar_blob_key"),
  resetTokenHash: text("reset_token_hash"),
  resetExpiresAt: integer("reset_expires_at"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const services = sqliteTable("services", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  technicianId: integer("technician_id").notNull(),
  name: text("name").notNull(),
  deviceTypes: text("device_types").notNull().default(""),
  priceFrom: integer("price_from").notNull().default(0),
  description: text("description").notNull().default(""),
  active: integer("active").notNull().default(1),
});

export const requests = sqliteTable("requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id").notNull(),
  category: text("category").notNull(),
  brand: text("brand").notNull().default(""),
  model: text("model").notNull().default(""),
  title: text("title").notNull(),
  description: text("description").notNull(),
  location: text("location").notNull().default(""),
  status: text("status", {
    enum: ["pending", "offers_received", "accepted", "in_progress", "completed", "cancelled"],
  }).notNull().default("pending"),
  estimateLow: integer("estimate_low"),
  estimateHigh: integer("estimate_high"),
  acceptedQuoteId: integer("accepted_quote_id"),
  finalPrice: integer("final_price"),
  imageBlobKey: text("image_blob_key"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const quotes = sqliteTable("quotes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  requestId: integer("request_id").notNull(),
  technicianId: integer("technician_id").notNull(),
  price: integer("price").notNull(),
  etaDays: integer("eta_days").notNull().default(2),
  message: text("message").notNull().default(""),
  includes: text("includes").notNull().default(""),
  status: text("status", { enum: ["pending", "accepted", "rejected", "withdrawn"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const reviews = sqliteTable("reviews", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  requestId: integer("request_id").notNull(),
  customerId: integer("customer_id").notNull(),
  technicianId: integer("technician_id").notNull(),
  rating: integer("rating").notNull(),
  text: text("text").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const reports = sqliteTable("reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  reporterId: integer("reporter_id").notNull(),
  subject: text("subject").notNull(),
  detail: text("detail").notNull().default(""),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
