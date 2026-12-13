// FixMe actions.
//
// DATA LAYER BOUNDARY: every read/write the client makes goes through these
// typed actions. The data behind them right now is clearly-labeled DEMO data
// (seeded once by `seedDemo`, only when the users table is empty) so all
// three roles can be tried. To connect the real Laravel REST API later,
// replace the handlers here with Axios calls to an env-configured API base
// URL (Sanctum bearer token) — the client contract stays the same.
// Nothing here claims to be a live production backend.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

// Demo-only password hashing (NOT production security; Laravel/Sanctum owns
// real auth when connected).
function hashPassword(pw: string): string {
  let h = 5381;
  const s = `fixme-demo:${pw}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return `demo$${h.toString(16)}`;
}

const userOut = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
  role: z.enum(["customer", "technician", "admin"]),
  phone: z.string(),
  location: z.string(),
  bio: z.string(),
  specialties: z.string(),
  verified: z.boolean(),
  suspended: z.boolean(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  avatarUrl: z.string().nullable(),
  createdAt: z.string(),
});

type UserRow = typeof schema.users.$inferSelect;
function toUser(u: UserRow, avatarUrl: string | null = null): z.infer<typeof userOut> {
  return {
    id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone,
    location: u.location, bio: u.bio, specialties: u.specialties,
    verified: u.verified === 1, suspended: u.suspended === 1,
    lat: u.lat, lng: u.lng, avatarUrl, createdAt: u.createdAt.toISOString(),
  };
}

const okResponse = z.object({ ok: z.literal(true) });

// Accounts originally created under the old fixme.demo domain now live at
// fixme.app; accept the old address at sign-in so existing credentials
// keep working unchanged.
function normalizeEmail(email: string): string {
  const e = email.toLowerCase();
  return e.endsWith("@fixme.demo") ? `${e.slice(0, -"@fixme.demo".length)}@fixme.app` : e;
}


// Session token derived from the stored password hash: unguessable without
// the account password, verified server-side on every scoped read.
function sessionToken(u: UserRow): string {
  let h1 = 5381;
  let h2 = 52711;
  const s = `fixme-session:${u.id}:${u.passwordHash}`;
  for (let round = 0; round < 64; round++) {
    for (let i = 0; i < s.length; i++) {
      h1 = ((h1 << 5) + h1 + s.charCodeAt(i)) >>> 0;
      h2 = ((h2 << 5) - h2 + s.charCodeAt(i)) >>> 0;
    }
  }
  return `${h1.toString(16)}.${h2.toString(16)}`;
}

// Public view of a user: no email or phone. Only the account owner and
// admins ever receive contact details.
function toPublicUser(u: UserRow, avatarUrl: string | null = null): z.infer<typeof userOut> {
  return { ...toUser(u, avatarUrl), email: "", phone: "" };
}

async function authUser(ctx: Ctx, token: string): Promise<UserRow> {
  const db = ctx.db<typeof schema>();
  const all = await db.select().from(schema.users);
  const me = all.find((u) => sessionToken(u) === token);
  if (!me || me.suspended === 1) throw new Error("Please log in again to continue.");
  return me;
}

async function loadState(ctx: Ctx, viewerId: number | null, token: string | null) {
  const db = ctx.db<typeof schema>();
  const [users, services, requests, quotes, reviews, reports] = await Promise.all([
    db.select().from(schema.users).orderBy(asc(schema.users.id)),
    db.select().from(schema.services).orderBy(asc(schema.services.id)),
    db.select().from(schema.requests).orderBy(desc(schema.requests.createdAt)),
    db.select().from(schema.quotes).orderBy(desc(schema.quotes.createdAt)),
    db.select().from(schema.reviews).orderBy(desc(schema.reviews.createdAt)),
    db.select().from(schema.reports).orderBy(desc(schema.reports.createdAt)),
  ]);
  // Scope everything to the authenticated viewer. Anonymous visitors get
  // public technician profiles, services, reviews and aggregate counts only.
  const viewerRow = viewerId != null ? users.find((u) => u.id === viewerId) : undefined;
  const viewer = viewerRow && token && sessionToken(viewerRow) === token && viewerRow.suspended !== 1 ? viewerRow : undefined;
  const isAdmin = viewer?.role === "admin";
  const myQuoteRequestIds = new Set(quotes.filter((q) => viewer && q.technicianId === viewer.id).map((q) => q.requestId));
  const visibleRequests = !viewer
    ? []
    : isAdmin
      ? requests
      : viewer.role === "customer"
        ? requests.filter((r) => r.customerId === viewer.id)
        : requests.filter((r) => ["pending", "offers_received"].includes(r.status) || myQuoteRequestIds.has(r.id));
  const visibleRequestIds = new Set(visibleRequests.map((r) => r.id));
  const visibleQuotes = !viewer
    ? []
    : isAdmin
      ? quotes
      : viewer.role === "customer"
        ? quotes.filter((q) => visibleRequestIds.has(q.requestId))
        : quotes.filter((q) => q.technicianId === viewer.id);
  const avatarUrls = new Map<number, string | null>(
    await Promise.all(users.map(async (u) => [u.id, u.avatarBlobKey ? await ctx.blobs.getUrl(u.avatarBlobKey) : null] as const)),
  );
  const visibleUsers = !viewer
    ? users.filter((u) => u.role === "technician").map((u) => toPublicUser(u, avatarUrls.get(u.id) ?? null))
    : isAdmin
      ? users.map((u) => toUser(u, avatarUrls.get(u.id) ?? null))
      : users
          .filter((u) => u.id === viewer.id || u.role === "technician" || (viewer.role === "technician" && u.role === "customer"))
          .map((u) => (u.id === viewer.id ? toUser(u, avatarUrls.get(u.id) ?? null) : toPublicUser(u, avatarUrls.get(u.id) ?? null)));
  const visibleReports = !viewer ? [] : isAdmin ? reports : reports.filter((r) => r.reporterId === viewer.id);

  const reqOut = await Promise.all(
    visibleRequests.map(async (r) => ({
      id: r.id, customerId: r.customerId, category: r.category, brand: r.brand,
      model: r.model, title: r.title, description: r.description, location: r.location,
      status: r.status, estimateLow: r.estimateLow, estimateHigh: r.estimateHigh,
      acceptedQuoteId: r.acceptedQuoteId, finalPrice: r.finalPrice,
      imageUrl: r.imageBlobKey ? await ctx.blobs.getUrl(r.imageBlobKey) : null,
      createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
    })),
  );
  return {
    seeded: users.length > 0,
    // The user this token actually authenticated (null when the
    // token is missing, stale or suspended). The client must use
    // this — not its stored id — to decide who is signed in:
    // a stale technician id is still present in the public
    // technician list, so looking it up there made an expired
    // session look signed in.
    viewerId: viewer ? viewer.id : null,
    stats: {
      customers: users.filter((u) => u.role === "customer").length,
      technicians: users.filter((u) => u.role === "technician").length,
      requests: requests.length,
      reviews: reviews.length,
    },
    users: visibleUsers,
    services: services.map((s) => ({
      id: s.id, technicianId: s.technicianId, name: s.name, deviceTypes: s.deviceTypes,
      priceFrom: s.priceFrom, description: s.description, active: s.active === 1,
    })),
    requests: reqOut,
    quotes: visibleQuotes.map((q) => ({
      id: q.id, requestId: q.requestId, technicianId: q.technicianId, price: q.price,
      etaDays: q.etaDays, message: q.message, includes: q.includes, status: q.status,
      createdAt: q.createdAt.toISOString(),
    })),
    reviews: reviews.map((r) => ({
      id: r.id, requestId: r.requestId, customerId: r.customerId, technicianId: r.technicianId,
      rating: r.rating, text: r.text, createdAt: r.createdAt.toISOString(),
    })),
    reports: visibleReports.map((r) => ({
      id: r.id, reporterId: r.reporterId, subject: r.subject, detail: r.detail,
      status: r.status, createdAt: r.createdAt.toISOString(),
    })),
  };
}

const stateResponse = z.object({
  seeded: z.boolean(),
  viewerId: z.number().nullable(),
  stats: z.object({ customers: z.number(), technicians: z.number(), requests: z.number(), reviews: z.number() }),
  users: z.array(userOut),
  services: z.array(z.object({
    id: z.number(), technicianId: z.number(), name: z.string(), deviceTypes: z.string(),
    priceFrom: z.number(), description: z.string(), active: z.boolean(),
  })),
  requests: z.array(z.object({
    id: z.number(), customerId: z.number(), category: z.string(), brand: z.string(),
    model: z.string(), title: z.string(), description: z.string(), location: z.string(),
    status: z.enum(["pending", "offers_received", "accepted", "in_progress", "completed", "cancelled"]),
    estimateLow: z.number().nullable(), estimateHigh: z.number().nullable(),
    acceptedQuoteId: z.number().nullable(), finalPrice: z.number().nullable(),
    imageUrl: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
  })),
  quotes: z.array(z.object({
    id: z.number(), requestId: z.number(), technicianId: z.number(), price: z.number(),
    etaDays: z.number(), message: z.string(), includes: z.string(),
    status: z.enum(["pending", "accepted", "rejected", "withdrawn"]), createdAt: z.string(),
  })),
  reviews: z.array(z.object({
    id: z.number(), requestId: z.number(), customerId: z.number(), technicianId: z.number(),
    rating: z.number(), text: z.string(), createdAt: z.string(),
  })),
  reports: z.array(z.object({
    id: z.number(), reporterId: z.number(), subject: z.string(), detail: z.string(),
    status: z.enum(["open", "resolved"]), createdAt: z.string(),
  })),
});

const DAY = 86_400_000;
function daysAgo(n: number): Date {
  return new Date(Date.now() - n * DAY);
}

async function seedDemoData(ctx: Ctx): Promise<boolean> {
  const db = ctx.db<typeof schema>();
  const existing = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
  if (existing.length > 0) return false;
  const pw = hashPassword("demo1234");
  const userRows: Array<typeof schema.users.$inferInsert> = [
    { name: "Mehdi El Jaouhari", email: "admin@fixme.app", passwordHash: pw, role: "admin", location: "Rabat, Maroc", bio: "Administrateur de la plateforme FixMe.", createdAt: daysAgo(120) },
    { name: "Amina Benali", email: "customer@fixme.app", passwordHash: pw, role: "customer", phone: "+212 6 61 23 45 67", location: "Casablanca Centre", createdAt: daysAgo(64) },
    { name: "Hamza Tazi", email: "jordan@fixme.app", passwordHash: pw, role: "customer", phone: "+212 6 62 41 78 90", location: "Bouknadel, Rabat", createdAt: daysAgo(48) },
    { name: "Sanae Bouabid", email: "priya@fixme.app", passwordHash: pw, role: "customer", phone: "+212 6 63 55 12 34", location: "Agdal, Rabat", createdAt: daysAgo(37) },
    { name: "Youssef Amrani", email: "tech@fixme.app", passwordHash: pw, role: "technician", phone: "+212 6 60 12 34 56", location: "Casablanca Centre", bio: "Spécialiste réparation téléphones : écrans et batteries le jour même, diagnostic honnête avant toute commande de pièce.", specialties: "Screen replacement, Battery, iPhone, Samsung", verified: 1, lat: 33.5731, lng: -7.5898, createdAt: daysAgo(110) },
    { name: "Salma Idrissi", email: "elena@fixme.app", passwordHash: pw, role: "technician", phone: "+212 6 61 45 67 89", location: "Rabat", bio: "Technicienne laptops et MacBook : diagnostic carte mère, batteries et thermique, réparations en toute sécurité des données.", specialties: "MacBook, Laptops, Battery, Thermal", verified: 1, lat: 34.0209, lng: -6.8416, createdAt: daysAgo(96) },
    { name: "Omar Bennani", email: "marcus@fixme.app", passwordHash: pw, role: "technician", phone: "+212 6 62 78 90 12", location: "Marrakech", bio: "Consoles et manettes portables : ports HDMI, stick drift, surchauffe. Chaque réparation est testée en charge avant restitution.", specialties: "Consoles, HDMI ports, Controllers, Switch", verified: 1, lat: 31.6295, lng: -7.9811, createdAt: daysAgo(81) },
    { name: "Nadia El Fassi", email: "nina@fixme.app", passwordHash: pw, role: "technician", phone: "+212 6 63 90 12 34", location: "Tanger", bio: "Tablettes, ports de charge et microsoudure de précision. Photos du défaut avant et après chaque intervention.", specialties: "Tablets, Charging ports, Microsoldering", verified: 1, lat: 35.7576, lng: -5.9288, createdAt: daysAgo(73) },
    { name: "Karim Ouldali", email: "diego@fixme.app", passwordHash: pw, role: "technician", phone: "+212 6 64 11 22 33", location: "Fès", bio: "Réparation générale d'appareils électroniques, téléphones et laptops. En cours de vérification FixMe.", specialties: "Phones, Laptops, Diagnostics", verified: 0, lat: 34.0181, lng: -5.0078, createdAt: daysAgo(6) },
    { name: "Fatima Zahra Ait Ali", email: "grace@fixme.app", passwordHash: pw, role: "technician", phone: "+212 6 65 33 44 55", location: "Agadir", bio: "Récupération de données et réparation carte mère pour téléphones que d'autres ateliers jugent irrécupérables.", specialties: "Data recovery, Board repair, Water damage", verified: 1, lat: 30.4215, lng: -9.5825, createdAt: daysAgo(88) },
  ];
  const insertedUsers = await db.insert(schema.users).values(userRows).returning({ id: schema.users.id, email: schema.users.email });
  const uid = (email: string) => insertedUsers.find((u) => u.email === email)?.id ?? 0;
  const maya = uid("customer@fixme.app"), jordan = uid("jordan@fixme.app"), priya = uid("priya@fixme.app");
  const sam = uid("tech@fixme.app"), elena = uid("elena@fixme.app"), marcus = uid("marcus@fixme.app");
  const nina = uid("nina@fixme.app"), diego = uid("diego@fixme.app"), grace = uid("grace@fixme.app");

  await db.insert(schema.services).values([
    { technicianId: sam, name: "Screen replacement", deviceTypes: "iPhone, Samsung, Pixel", priceFrom: 89, description: "OEM-grade screens, fitted same day for most models." },
    { technicianId: sam, name: "Battery replacement", deviceTypes: "iPhone, Samsung", priceFrom: 59, description: "Health-checked batteries with a 12-month warranty." },
    { technicianId: elena, name: "MacBook battery & service", deviceTypes: "MacBook Air, MacBook Pro", priceFrom: 149, description: "Swollen or worn batteries replaced, fans and thermals serviced." },
    { technicianId: elena, name: "Laptop diagnostics", deviceTypes: "Windows laptops, MacBook", priceFrom: 45, description: "No-boot, overheating and noise faults traced to the component." },
    { technicianId: marcus, name: "HDMI port repair", deviceTypes: "PS5, Xbox, Switch dock", priceFrom: 95, description: "Damaged HDMI ports replaced and load-tested." },
    { technicianId: marcus, name: "Controller stick drift", deviceTypes: "Switch, PS5, Xbox controllers", priceFrom: 45, description: "Hall-effect sticks fitted to stop drift returning." },
    { technicianId: nina, name: "Charging port repair", deviceTypes: "Phones, tablets", priceFrom: 65, description: "Loose or dead charging ports replaced, not just cleaned." },
    { technicianId: nina, name: "Tablet screen & touch", deviceTypes: "iPad, Galaxy Tab", priceFrom: 99, description: "Glass, digitizer and display faults diagnosed first." },
    { technicianId: diego, name: "General diagnostics", deviceTypes: "Phones, laptops", priceFrom: 35, description: "Fault finding with a written estimate before repair." },
    { technicianId: grace, name: "Data recovery", deviceTypes: "Phones, laptops, drives", priceFrom: 180, description: "Recovery from dead or water-damaged devices where possible." },
    { technicianId: grace, name: "Board-level repair", deviceTypes: "iPhone, MacBook", priceFrom: 160, description: "Microsoldering for shorts, charging ICs and backlight faults." },
  ]);

  type ReqInsert = typeof schema.requests.$inferInsert;
  const reqRows: ReqInsert[] = [
    { customerId: maya, category: "Phone", brand: "Apple", model: "iPhone 13", title: "Cracked screen, touch still works", description: "Dropped it on concrete yesterday. The glass is cracked across the top corner and there are lines near the edge, but touch and Face ID still work. I need it back before the weekend if possible.", location: "Casablanca Centre", status: "offers_received", estimateLow: 90, estimateHigh: 160, createdAt: daysAgo(2), updatedAt: daysAgo(1) },
    { customerId: maya, category: "Laptop", brand: "Apple", model: "MacBook Air M1", title: "Battery swelling, trackpad lifting", description: "The base is bulging slightly and the trackpad click feels stiff. Battery health says service recommended. I have backed everything up.", location: "Casablanca Centre", status: "in_progress", estimateLow: 150, estimateHigh: 230, createdAt: daysAgo(5), updatedAt: daysAgo(1) },
    { customerId: maya, category: "Phone", brand: "Samsung", model: "Galaxy S22", title: "Charges only at an angle", description: "The cable has to be held at an angle to charge. Tried two cables, same result.", location: "Casablanca Centre", status: "completed", estimateLow: 60, estimateHigh: 110, finalPrice: 85, createdAt: daysAgo(21), updatedAt: daysAgo(18) },
    { customerId: maya, category: "Tablet", brand: "Apple", model: "iPad Air (4th gen)", title: "Dead spot on the touchscreen", description: "A vertical strip in the middle does not respond to touch. No cracks. Started after the last update, but a restart did not help.", location: "Casablanca Centre", status: "pending", estimateLow: 70, estimateHigh: 140, createdAt: daysAgo(0.2), updatedAt: daysAgo(0.2) },
    { customerId: jordan, category: "Phone", brand: "Google", model: "Pixel 8", title: "Rear camera photos are blurry", description: "Main camera will not focus since a drop last week. Front camera is fine, lens glass looks undamaged.", location: "Bouknadel, Rabat", status: "pending", estimateLow: 80, estimateHigh: 170, createdAt: daysAgo(1), updatedAt: daysAgo(1) },
    { customerId: priya, category: "Laptop", brand: "Dell", model: "XPS 13", title: "Fan is loud and laptop overheats", description: "Fan ramps up constantly and the base gets hot during video calls. It has shut down twice from heat.", location: "Agdal, Rabat", status: "offers_received", estimateLow: 60, estimateHigh: 140, createdAt: daysAgo(3), updatedAt: daysAgo(2) },
    { customerId: jordan, category: "Console", brand: "Nintendo", model: "Switch (OLED)", title: "Left Joy-Con drifts upward", description: "Character walks on its own in games. Calibration does not fix it.", location: "Bouknadel, Rabat", status: "accepted", estimateLow: 40, estimateHigh: 80, createdAt: daysAgo(4), updatedAt: daysAgo(2) },
    { customerId: priya, category: "Laptop", brand: "HP", model: "Pavilion 15", title: "Will not power on", description: "No lights at all with the charger connected. Was working the night before.", location: "Agdal, Rabat", status: "completed", estimateLow: 90, estimateHigh: 200, finalPrice: 160, createdAt: daysAgo(30), updatedAt: daysAgo(26) },
    { customerId: jordan, category: "Console", brand: "Sony", model: "PlayStation 5", title: "No picture, HDMI port feels loose", description: "TV says no signal. The HDMI cable wiggles in the port. Tried a second cable and TV input.", location: "Bouknadel, Rabat", status: "pending", estimateLow: 90, estimateHigh: 160, createdAt: daysAgo(0.5), updatedAt: daysAgo(0.5) },
    { customerId: maya, category: "Audio", brand: "Apple", model: "AirPods Pro case", title: "Case will not charge", description: "Case light does not come on with cable or wireless charging.", location: "Casablanca Centre", status: "cancelled", createdAt: daysAgo(40), updatedAt: daysAgo(39) },
    { customerId: jordan, category: "Phone", brand: "Apple", model: "iPhone 12", title: "Battery drains by midday", description: "Battery health at 78%. Drops from 100 to 40 percent by lunch with light use.", location: "Bouknadel, Rabat", status: "completed", estimateLow: 60, estimateHigh: 95, finalPrice: 79, createdAt: daysAgo(16), updatedAt: daysAgo(14) },
    { customerId: priya, category: "Console", brand: "Nintendo", model: "Switch Lite", title: "Cracked screen after a fall", description: "Screen cracked in the corner, display still shows but touch is unreliable near the crack.", location: "Agdal, Rabat", status: "completed", estimateLow: 85, estimateHigh: 140, finalPrice: 110, createdAt: daysAgo(24), updatedAt: daysAgo(21) },
  ];
  const insertedReqs = await db.insert(schema.requests).values(reqRows).returning({ id: schema.requests.id });
  const rid = (i: number) => insertedReqs[i]?.id ?? 0;

  const quoteRows: Array<typeof schema.quotes.$inferInsert> = [
    { requestId: rid(0), technicianId: sam, price: 119, etaDays: 1, message: "I have the iPhone 13 screen in stock and can fit it same day. I will check the frame for bending first, since lines at the edge can mean the display itself is damaged.", includes: "OEM-grade screen, fitting, 12-month warranty", status: "pending", createdAt: daysAgo(1.5) },
    { requestId: rid(0), technicianId: nina, price: 135, etaDays: 2, message: "Happy to replace the screen and test Face ID and True Tone with you at pickup. Two days because I order the panel in.", includes: "Screen, fitting, full function test", status: "pending", createdAt: daysAgo(1.2) },
    { requestId: rid(0), technicianId: grace, price: 149, etaDays: 1, message: "Premium panel with the closest colour match to the original. Same-day if you drop it off before noon.", includes: "Premium screen, fitting, 12-month warranty", status: "pending", createdAt: daysAgo(1) },
    { requestId: rid(1), technicianId: elena, price: 189, etaDays: 3, message: "Swollen batteries should come out promptly. Price includes a new battery, safe disposal of the old one, and a thermal clean while it is open.", includes: "Battery, fitting, disposal, thermal service", status: "accepted", createdAt: daysAgo(4) },
    { requestId: rid(2), technicianId: nina, price: 85, etaDays: 2, message: "Sounds like a worn charging port. I will confirm with a test board before replacing anything.", includes: "Charging port, fitting, charge test", status: "accepted", createdAt: daysAgo(20) },
    { requestId: rid(5), technicianId: elena, price: 95, etaDays: 2, message: "Likely dust build-up and dried thermal paste, possibly a failing fan. I will open, clean and re-paste first and only replace the fan if it is noisy on the bench.", includes: "Clean, thermal paste, fan test", status: "pending", createdAt: daysAgo(2) },
    { requestId: rid(5), technicianId: diego, price: 75, etaDays: 3, message: "I can clean the fan and replace the thermal paste. If the fan itself is failing I will quote that separately before doing it.", includes: "Clean and thermal paste", status: "pending", createdAt: daysAgo(2.2) },
    { requestId: rid(6), technicianId: marcus, price: 65, etaDays: 2, message: "Hall-effect stick fitted so the drift does not come back. I will test both sticks while it is with me.", includes: "Hall-effect stick, fitting, calibration", status: "accepted", createdAt: daysAgo(3) },
    { requestId: rid(7), technicianId: elena, price: 160, etaDays: 4, message: "No-power faults need board diagnostics first. This covers tracing the fault and the most common component repairs; I will call before anything beyond this price.", includes: "Diagnostics and component repair", status: "accepted", createdAt: daysAgo(29) },
    { requestId: rid(10), technicianId: sam, price: 79, etaDays: 1, message: "Battery in stock, fitted in about 40 minutes. Health will show 100 percent afterwards.", includes: "Battery, fitting, 12-month warranty", status: "accepted", createdAt: daysAgo(15) },
    { requestId: rid(11), technicianId: marcus, price: 110, etaDays: 3, message: "New screen assembly fitted and touch-tested across the whole panel before handover.", includes: "Screen assembly, fitting, touch test", status: "accepted", createdAt: daysAgo(23) },
  ];
  const insertedQuotes = await db.insert(schema.quotes).values(quoteRows).returning({ id: schema.quotes.id });
  const qid = (i: number) => insertedQuotes[i]?.id ?? 0;
  // Link accepted quotes back onto their requests.
  const links: Array<[number, number]> = [[1, 3], [2, 4], [6, 7], [7, 8], [10, 9], [11, 10]];
  for (const [r, q] of links) {
    await db.update(schema.requests).set({ acceptedQuoteId: qid(q) }).where(eq(schema.requests.id, rid(r)));
  }

  await db.insert(schema.reviews).values([
    { requestId: rid(2), customerId: maya, technicianId: nina, rating: 5, text: "Charging is solid again and Nina showed me the worn port she removed. Final price matched the quote exactly.", createdAt: daysAgo(18) },
    { requestId: rid(7), customerId: priya, technicianId: elena, rating: 4, text: "Took a day longer than estimated, but Elena explained the fault clearly and the laptop has been perfect since.", createdAt: daysAgo(25) },
    { requestId: rid(10), customerId: jordan, technicianId: sam, rating: 5, text: "In and out in under an hour. Battery health back to 100 percent and the price was the price.", createdAt: daysAgo(14) },
    { requestId: rid(11), customerId: priya, technicianId: marcus, rating: 5, text: "Screen looks brand new and Marcus tested every button with me at pickup.", createdAt: daysAgo(21) },
  ]);

  await db.insert(schema.reports).values([
    { reporterId: jordan, subject: "Quote price changed at pickup", detail: "A technician quoted one price in the app and asked for more in person without explaining why.", status: "open", createdAt: daysAgo(2) },
    { reporterId: priya, subject: "Duplicate listing suspected", detail: "Two technician profiles appear to use the same photos.", status: "resolved", createdAt: daysAgo(12) },
  ]);
  return true;
}

export const Actions = {
  getState: defineAction({
    description: "Load FixMe data scoped to the authenticated viewer (anonymous: public technician profiles and counts only; admin: full data).",
    request: z.object({ viewerId: z.number().int().positive().nullable(), token: z.string().max(200).nullable() }),
    response: stateResponse,
    async handler(ctx, args) {
      return loadState(ctx, args.viewerId, args.token);
    },
  }),

  seedDemo: defineAction({
    description: "Seed the initial FixMe accounts and repair activity once, only if no users exist yet.",
    request: z.object({}),
    response: z.object({ seeded: z.boolean() }),
    async handler(ctx) {
      const seeded = await seedDemoData(ctx);
      if (seeded) ctx.invalidateQueries();
      return { seeded };
    },
  }),

  signup: defineAction({
    description: "Create a customer or technician account and return its id.",
    request: z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().trim().email().max(120),
      password: z.string().min(6).max(72),
      role: z.enum(["customer", "technician"]),
      location: z.string().trim().max(80).default(""),
    }),
    response: z.object({ userId: z.number(), token: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const email = normalizeEmail(args.email);
      const existing = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
      if (existing.length > 0) throw new Error("An account with this email already exists. Try logging in instead.");
      const rows = await db.insert(schema.users).values({
        name: args.name, email, passwordHash: hashPassword(args.password),
        role: args.role, location: args.location,
      }).returning();
      const row = rows[0];
      if (!row) throw new Error("Could not create the account. Please try again.");
      ctx.invalidateQueries();
      return { userId: row.id, token: sessionToken(row) };
    },
  }),

  login: defineAction({
    description: "Log in with email and password; returns the user id and role.",
    request: z.object({
      email: z.string().trim().email().max(120),
      password: z.string().min(1).max(72),
    }),
    response: z.object({ userId: z.number(), role: z.enum(["customer", "technician", "admin"]), token: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.users).where(eq(schema.users.email, normalizeEmail(args.email))).limit(1);
      const user = rows[0];
      if (!user || user.passwordHash !== hashPassword(args.password)) {
        throw new Error("Email or password is incorrect.");
      }
      if (user.suspended === 1) throw new Error("This account is suspended. Contact the FixMe team for help.");
      return { userId: user.id, role: user.role, token: sessionToken(user) };
    },
  }),

  forgotPassword: defineAction({
    description: "Start a password reset: issues a one-time reset code shown in the app.",
    request: z.object({ email: z.string().trim().email().max(120) }),
    response: z.object({ message: z.string(), resetToken: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.users).where(eq(schema.users.email, normalizeEmail(args.email))).limit(1);
      const user = rows[0];
      if (!user) {
        return { message: "No account uses that email. Check the spelling, or create an account instead.", resetToken: null };
      }
      if (user.suspended === 1) throw new Error("This account is suspended. Contact the FixMe team for help.");
      // Reset codes are shown on screen, so they are only issued for the
      // seeded customer/technician accounts — never for admin or
      // registered accounts.
      if (user.role === "admin" || !user.email.endsWith("@fixme.app")) {
        return {
          message: "Password reset isn't available for this account here. Contact the FixMe team for help.",
          resetToken: null,
        };
      }
      const resetToken = globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 20);
      await db.update(schema.users).set({
        resetTokenHash: hashPassword(resetToken),
        resetExpiresAt: Date.now() + 30 * 60_000,
      }).where(eq(schema.users.id, user.id));
      return {
        message: "Use the reset code shown below to set a new password. It expires in 30 minutes.",
        resetToken,
      };
    },
  }),

  resetPassword: defineAction({
    description: "Complete the password reset with the one-time code from forgotPassword and set a new password.",
    request: z.object({
      email: z.string().trim().email().max(120),
      resetToken: z.string().trim().min(8).max(64),
      newPassword: z.string().min(6).max(72),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.users).where(eq(schema.users.email, normalizeEmail(args.email))).limit(1);
      const user = rows[0];
      if (user && (user.role === "admin" || !user.email.endsWith("@fixme.app"))) {
        throw new Error("Password reset isn't available for this account here. Contact the FixMe team for help.");
      }
      if (!user || !user.resetTokenHash || user.resetTokenHash !== hashPassword(args.resetToken)) {
        throw new Error("That reset code is not valid. Request a new code and try again.");
      }
      if (!user.resetExpiresAt || user.resetExpiresAt < Date.now()) {
        throw new Error("That reset code has expired. Request a new code and try again.");
      }
      await db.update(schema.users).set({
        passwordHash: hashPassword(args.newPassword),
        resetTokenHash: null,
        resetExpiresAt: null,
      }).where(eq(schema.users.id, user.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setProfilePhoto: defineAction({
    description: "Upload, replace, or remove the signed-in user's profile photo (stored as an owned blob).",
    request: z.object({
      token: z.string().max(200),
      userId: z.number().int().positive(),
      imageBase64: z.string().max(8_000_000).nullable(),
      imageMime: z.string().max(60).nullable(),
    }),
    response: z.object({ ok: z.literal(true), avatarUrl: z.string().nullable() }),
    async handler(ctx, args): Promise<{ ok: true; avatarUrl: string | null }> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token);
      if (me.id !== args.userId) throw new Error("You can only change your own profile photo.");
      if (!args.imageBase64) {
        await db.update(schema.users).set({ avatarBlobKey: null }).where(eq(schema.users.id, me.id));
        ctx.invalidateQueries();
        return { ok: true, avatarUrl: null };
      }
      const allowed = ["image/png", "image/jpeg", "image/webp", "image/gif"];
      if (!args.imageMime || !allowed.includes(args.imageMime)) {
        throw new Error("Please choose a PNG, JPEG, WebP, or GIF image.");
      }
      const bytes = Uint8Array.from(atob(args.imageBase64), (c) => c.charCodeAt(0));
      if (bytes.length === 0 || bytes.length > 6_000_000) {
        throw new Error("That photo is too large. Please choose an image under 6 MB.");
      }
      const key = `profile-photos/${me.id}-${Date.now()}`;
      await ctx.blobs.put(key, bytes, { contentType: args.imageMime });
      await db.update(schema.users).set({ avatarBlobKey: key }).where(eq(schema.users.id, me.id));
      ctx.invalidateQueries();
      return { ok: true, avatarUrl: await ctx.blobs.getUrl(key) };
    },
  }),

  updateProfile: defineAction({
    description: "Update a user's profile fields (name, phone, location, bio, specialties).",
    request: z.object({
      token: z.string().max(200),
      userId: z.number().int().positive(),
      name: z.string().trim().min(2).max(80),
      phone: z.string().trim().max(30),
      location: z.string().trim().max(80),
      bio: z.string().trim().max(600),
      specialties: z.string().trim().max(200),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.id !== args.userId && me.role !== "admin") throw new Error("You can only edit your own profile.");
      await db.update(schema.users).set({
        name: args.name, phone: args.phone, location: args.location,
        bio: args.bio, specialties: args.specialties,
      }).where(eq(schema.users.id, args.userId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createRequest: defineAction({
    description: "Create a repair request, optionally with one attached photo stored as a blob.",
    request: z.object({
      token: z.string().max(200),
      customerId: z.number().int().positive(),
      category: z.string().trim().min(1).max(40),
      brand: z.string().trim().max(60),
      model: z.string().trim().max(80),
      title: z.string().trim().min(4).max(120),
      description: z.string().trim().min(10).max(2000),
      location: z.string().trim().max(80),
      estimateLow: z.number().int().min(0).max(100000).nullable(),
      estimateHigh: z.number().int().min(0).max(100000).nullable(),
      imageBase64: z.string().max(8_000_000).nullable(),
      imageMime: z.string().max(60).nullable(),
    }),
    response: z.object({ requestId: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.id !== args.customerId || me.role !== "customer") throw new Error("Only the signed-in customer can submit this request.");
      let imageBlobKey: string | null = null;
      if (args.imageBase64 && args.imageMime && args.imageMime.startsWith("image/")) {
        const bytes = Uint8Array.from(atob(args.imageBase64), (c) => c.charCodeAt(0));
        imageBlobKey = `request-photos/${args.customerId}-${Date.now()}`;
        await ctx.blobs.put(imageBlobKey, bytes, { contentType: args.imageMime });
      }
      const rows = await db.insert(schema.requests).values({
        customerId: args.customerId, category: args.category, brand: args.brand,
        model: args.model, title: args.title, description: args.description,
        location: args.location, status: "pending",
        estimateLow: args.estimateLow, estimateHigh: args.estimateHigh, imageBlobKey,
      }).returning({ id: schema.requests.id });
      const row = rows[0];
      if (!row) throw new Error("Could not submit the request. Please try again.");
      ctx.invalidateQueries();
      return { requestId: row.id };
    },
  }),

  cancelRequest: defineAction({
    description: "Cancel a repair request that has not been completed.",
    request: z.object({
      token: z.string().max(200), requestId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token);
      const reqRows = await db.select().from(schema.requests).where(eq(schema.requests.id, args.requestId)).limit(1);
      if (!reqRows[0] || (reqRows[0].customerId !== me.id && me.role !== "admin")) throw new Error("You can only cancel your own request.");
      if (reqRows[0].status === "completed" || reqRows[0].status === "cancelled") {
        throw new Error(`This request is already ${reqRows[0].status} and cannot be cancelled.`);
      }
      await db.update(schema.requests)
        .set({ status: "cancelled", updatedAt: new Date() })
        .where(eq(schema.requests.id, args.requestId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  submitQuote: defineAction({
    description: "A technician submits a quote for a repair request; the request moves to offers received.",
    request: z.object({
      token: z.string().max(200),
      requestId: z.number().int().positive(),
      technicianId: z.number().int().positive(),
      price: z.number().int().min(1).max(100000),
      etaDays: z.number().int().min(1).max(60),
      message: z.string().trim().min(4).max(1000),
      includes: z.string().trim().max(300),
    }),
    response: z.object({ quoteId: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.id !== args.technicianId || me.role !== "technician") throw new Error("Only the signed-in technician can send this quote.");
      const reqRows = await db.select().from(schema.requests).where(eq(schema.requests.id, args.requestId)).limit(1);
      const req = reqRows[0];
      if (!req) throw new Error("That request no longer exists.");
      if (req.status !== "pending" && req.status !== "offers_received") {
        throw new Error("This request is no longer accepting quotes.");
      }
      const existingQuotes = await db.select().from(schema.quotes).where(eq(schema.quotes.requestId, args.requestId));
      if (existingQuotes.some((q) => q.technicianId === args.technicianId && q.status === "pending")) {
        throw new Error("You already have a pending quote on this request. Withdraw it before sending a new one.");
      }
      const rows = await db.insert(schema.quotes).values({
        requestId: args.requestId, technicianId: args.technicianId, price: args.price,
        etaDays: args.etaDays, message: args.message, includes: args.includes, status: "pending",
      }).returning({ id: schema.quotes.id });
      const row = rows[0];
      if (!row) throw new Error("Could not send the quote. Please try again.");
      await db.update(schema.requests)
        .set({ status: "offers_received", updatedAt: new Date() })
        .where(eq(schema.requests.id, args.requestId));
      ctx.invalidateQueries();
      return { quoteId: row.id };
    },
  }),

  withdrawQuote: defineAction({
    description: "A technician withdraws their pending quote.",
    request: z.object({
      token: z.string().max(200), quoteId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token);
      const qRows = await db.select().from(schema.quotes).where(eq(schema.quotes.id, args.quoteId)).limit(1);
      if (!qRows[0] || qRows[0].technicianId !== me.id) throw new Error("You can only withdraw your own quote.");
      if (qRows[0].status !== "pending") throw new Error(`Only a pending quote can be withdrawn — this quote is ${qRows[0].status}.`);
      await db.update(schema.quotes).set({ status: "withdrawn" }).where(eq(schema.quotes.id, args.quoteId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  acceptQuote: defineAction({
    description: "Customer accepts a quote; other pending quotes are rejected and the request is accepted.",
    request: z.object({
      token: z.string().max(200), quoteId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const quoteRows = await db.select().from(schema.quotes).where(eq(schema.quotes.id, args.quoteId)).limit(1);
      const quote = quoteRows[0];
      if (!quote || quote.status !== "pending") throw new Error("That quote is no longer available.");
      const me = await authUser(ctx, args.token);
      const ownerRows = await db.select().from(schema.requests).where(eq(schema.requests.id, quote.requestId)).limit(1);
      if (!ownerRows[0] || ownerRows[0].customerId !== me.id) throw new Error("You can only accept quotes on your own request.");
      const siblings = await db.select().from(schema.quotes).where(eq(schema.quotes.requestId, quote.requestId));
      for (const q of siblings) {
        if (q.status === "pending") {
          await db.update(schema.quotes)
            .set({ status: q.id === quote.id ? "accepted" : "rejected" })
            .where(eq(schema.quotes.id, q.id));
        }
      }
      await db.update(schema.requests)
        .set({ status: "accepted", acceptedQuoteId: quote.id, updatedAt: new Date() })
        .where(eq(schema.requests.id, quote.requestId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateRepair: defineAction({
    description: "Technician updates an accepted repair's status and records the final price on completion.",
    request: z.object({
      token: z.string().max(200),
      requestId: z.number().int().positive(),
      status: z.enum(["in_progress", "completed"]),
      finalPrice: z.number().int().min(0).max(100000).nullable(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token);
      const reqRows = await db.select().from(schema.requests).where(eq(schema.requests.id, args.requestId)).limit(1);
      const accQuote = reqRows[0]?.acceptedQuoteId != null
        ? (await db.select().from(schema.quotes).where(eq(schema.quotes.id, reqRows[0].acceptedQuoteId)).limit(1))[0]
        : undefined;
      if (!accQuote || accQuote.technicianId !== me.id) throw new Error("Only the assigned technician can update this repair.");
      await db.update(schema.requests).set({
        status: args.status,
        finalPrice: args.status === "completed" ? args.finalPrice : null,
        updatedAt: new Date(),
      }).where(eq(schema.requests.id, args.requestId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveService: defineAction({
    description: "Create or update a technician service offering.",
    request: z.object({
      token: z.string().max(200),
      id: z.number().int().positive().nullable(),
      technicianId: z.number().int().positive(),
      name: z.string().trim().min(2).max(80),
      deviceTypes: z.string().trim().max(120),
      priceFrom: z.number().int().min(0).max(100000),
      description: z.string().trim().max(400),
      active: z.boolean(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.id !== args.technicianId) throw new Error("You can only manage your own services.");
      const values = {
        technicianId: args.technicianId, name: args.name, deviceTypes: args.deviceTypes,
        priceFrom: args.priceFrom, description: args.description, active: args.active ? 1 : 0,
      };
      if (args.id) {
        const svcRows = await db.select().from(schema.services).where(eq(schema.services.id, args.id)).limit(1);
        if (!svcRows[0]) throw new Error("That service no longer exists.");
        if (svcRows[0].technicianId !== me.id) throw new Error("You can only edit your own services.");
        await db.update(schema.services).set(values).where(eq(schema.services.id, args.id));
      } else {
        await db.insert(schema.services).values(values);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteService: defineAction({
    description: "Delete a technician service offering.",
    request: z.object({
      token: z.string().max(200), id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token);
      const svcRows = await db.select().from(schema.services).where(eq(schema.services.id, args.id)).limit(1);
      if (!svcRows[0] || svcRows[0].technicianId !== me.id) throw new Error("You can only delete your own services.");
      await db.delete(schema.services).where(eq(schema.services.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addReview: defineAction({
    description: "Customer reviews a completed repair.",
    request: z.object({
      token: z.string().max(200),
      requestId: z.number().int().positive(),
      customerId: z.number().int().positive(),
      technicianId: z.number().int().positive(),
      rating: z.number().int().min(1).max(5),
      text: z.string().trim().max(600),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.id !== args.customerId) throw new Error("You can only review as yourself.");
      const reqRows = await db.select().from(schema.requests).where(eq(schema.requests.id, args.requestId)).limit(1);
      const req = reqRows[0];
      if (!req) throw new Error("That request no longer exists.");
      if (req.customerId !== me.id) throw new Error("You can only review your own completed repair.");
      if (req.status !== "completed") throw new Error("You can review this repair once it is completed.");
      const accQuote = req.acceptedQuoteId != null
        ? (await db.select().from(schema.quotes).where(eq(schema.quotes.id, req.acceptedQuoteId)).limit(1))[0]
        : undefined;
      if (!accQuote || accQuote.technicianId !== args.technicianId) {
        throw new Error("That technician did not complete this repair.");
      }
      const existingReviews = await db.select().from(schema.reviews).where(eq(schema.reviews.requestId, args.requestId));
      if (existingReviews.some((r) => r.customerId === me.id)) {
        throw new Error("You have already reviewed this repair.");
      }
      await db.insert(schema.reviews).values({
        requestId: args.requestId, customerId: args.customerId,
        technicianId: args.technicianId, rating: args.rating, text: args.text,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminSetVerified: defineAction({
    description: "Admin approves or revokes a technician's verified status.",
    request: z.object({
      token: z.string().max(200), userId: z.number().int().positive(), verified: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.role !== "admin") throw new Error("Admins only.");
      await db.update(schema.users).set({ verified: args.verified ? 1 : 0 }).where(eq(schema.users.id, args.userId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminSetSuspended: defineAction({
    description: "Admin suspends or reactivates a user account.",
    request: z.object({
      token: z.string().max(200), userId: z.number().int().positive(), suspended: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.role !== "admin") throw new Error("Admins only.");
      await db.update(schema.users).set({ suspended: args.suspended ? 1 : 0 }).where(eq(schema.users.id, args.userId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createReport: defineAction({
    description: "Report an issue to the FixMe admin team.",
    request: z.object({
      token: z.string().max(200),
      reporterId: z.number().int().positive(),
      subject: z.string().trim().min(4).max(120),
      detail: z.string().trim().max(1000),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.id !== args.reporterId) throw new Error("You can only report as yourself.");
      await db.insert(schema.reports).values({
        reporterId: args.reporterId, subject: args.subject, detail: args.detail, status: "open",
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resolveReport: defineAction({
    description: "Admin marks a reported issue resolved.",
    request: z.object({
      token: z.string().max(200), id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const me = await authUser(ctx, args.token); if (me.role !== "admin") throw new Error("Admins only.");
      await db.update(schema.reports).set({ status: "resolved" }).where(eq(schema.reports.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  assistantChat: defineAction({
    description: "FixMe AI assistant: cautious repair guidance with possible causes, follow-up questions, an estimated price range (never a guarantee), and a draft repair-request description.",
    request: z.object({
      messages: z.array(z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(2000),
      })).min(1).max(30),
      // Interface language: Fixpert replies (and drafts the request) in it.
      language: z.enum(["en", "fr", "ar"]).optional(),
    }),
    response: z.object({
      reply: z.string(),
      possibleCauses: z.array(z.string()).max(5),
      followUpQuestions: z.array(z.string()).max(4),
      estimateLow: z.number().nullable(),
      estimateHigh: z.number().nullable(),
      needsMoreInfo: z.boolean(),
      requestDraft: z.string(),
      deviceGuess: z.string(),
    }),
    async handler(ctx, args) {
      const transcript = args.messages
        .map((m) => `${m.role === "user" ? "Customer" : "Assistant"}: ${m.content}`)
        .join("\n");
      const languageName = args.language === "fr" ? "French" : args.language === "ar" ? "Arabic" : "English";
      try {
        return await ctx.inference.complete(
          `You are Fixpert, the friendly falcon AI repair assistant for FixMe, a platform connecting customers with local device-repair technicians. Continue this conversation helpfully and briefly.\n\n${transcript}\n\nReply entirely in ${languageName}, including possibleCauses, followUpQuestions and requestDraft (deviceGuess stays the plain device name). Rules: never present a diagnosis or price as guaranteed fact — use cautious language ("could", "often", "a technician would need to check"). Give an estimated repair price range in USD only when the device and problem are clear enough; otherwise set estimates to null and needsMoreInfo true. Ask at most two useful follow-up questions. requestDraft: a clear repair-request description the customer could submit, written in first person, only from facts they gave; empty string if too little is known. deviceGuess: e.g. "Apple iPhone 13" or empty string.`,
          {
            schema: z.object({
              reply: z.string(),
              possibleCauses: z.array(z.string()).max(5),
              followUpQuestions: z.array(z.string()).max(4),
              estimateLow: z.number().nullable(),
              estimateHigh: z.number().nullable(),
              needsMoreInfo: z.boolean(),
              requestDraft: z.string(),
              deviceGuess: z.string(),
            }),
          },
        );
      } catch {
        const fallback = {
          en: {
            reply: "I could not reach the assistant service just now. Tell me the device model and exactly what happens (and when it started), and I will help you describe it clearly for a technician. A technician still needs to inspect the device before any price is final.",
            followUpQuestions: ["What is the exact device model?", "When did the problem start, and did anything happen just before?"],
          },
          fr: {
            reply: "Je n'ai pas pu joindre le service de l'assistant pour le moment. Dites-moi le modèle de l'appareil et exactement ce qui se passe (et quand cela a commencé), et je vous aiderai à le décrire clairement pour un technicien. Un technicien doit toujours inspecter l'appareil avant tout prix final.",
            followUpQuestions: ["Quel est le modèle exact de l'appareil ?", "Quand le problème a-t-il commencé, et s'est-il passé quelque chose juste avant ?"],
          },
          ar: {
            reply: "تعذّر عليّ الوصول إلى خدمة المساعد الآن. أخبرني بطراز الجهاز وما يحدث بالضبط (ومتى بدأ)، وسأساعدك على وصفه بوضوح للفنّي. ما زال على الفنّي فحص الجهاز قبل أي سعر نهائي.",
            followUpQuestions: ["ما طراز الجهاز بالضبط؟", "متى بدأت المشكلة، وهل حدث شيء قبلها مباشرة؟"],
          },
        }[args.language ?? "en"];
        return {
          reply: fallback.reply,
          possibleCauses: [],
          followUpQuestions: fallback.followUpQuestions,
          estimateLow: null,
          estimateHigh: null,
          needsMoreInfo: true,
          requestDraft: "",
          deviceGuess: "",
        };
      }
    },
  }),
} satisfies ActionsModule;
