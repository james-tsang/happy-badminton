import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  doublePrecision,
  geometry,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- 列舉 ----------

export const sexEnum = pgEnum("sex", ["male", "female"]);
export const visibilityEnum = pgEnum("visibility_level", ["private", "group_staff", "public"]);
export const providerEnum = pgEnum("auth_provider", ["google", "line", "facebook", "credentials"]);
export const platformRoleEnum = pgEnum("platform_role", ["super_admin", "admin", "reviewer"]);
export const groupVisibilityEnum = pgEnum("group_visibility", ["public", "private"]);
// 團內角色同時也是身分層級：owner/staff → 幹部層級
export const memberRoleEnum = pgEnum("member_role", ["owner", "staff", "member", "external"]);
export const billingEnum = pgEnum("billing_mode", ["per_session", "none"]);
export const waitlistModeEnum = pgEnum("waitlist_mode", ["auto", "manual"]);
// flat 臨打價、by_sex 男女不同價、split 場地加球錢均分、court_own_shuttle 場地費＋自備球、other 其他
export const feeTypeEnum = pgEnum("fee_type", ["flat", "by_sex", "split", "court_own_shuttle", "other"]);
export const sessionStatusEnum = pgEnum("session_status", ["scheduled", "cancelled", "finished"]);
export const registrationStatusEnum = pgEnum("registration_status", [
  "confirmed", // 正取
  "waitlisted", // 候補
  "on_leave", // 請假（固定成員）
  "pending_approval", // 待核准（程度不符）
  "cancelled", // 取消
]);
export const paymentStatusEnum = pgEnum("payment_status", ["unpaid", "paid", "refunded"]);
export const paymentMethodEnum = pgEnum("payment_method", ["cash", "transfer", "line_pay", "season"]);
export const playerStateEnum = pgEnum("player_state", ["active", "resting", "left"]);
export const matchStatusEnum = pgEnum("match_status", ["planned", "playing", "finished"]);
export const matchFormatEnum = pgEnum("match_format", ["doubles", "singles"]);
export const suggestionModeEnum = pgEnum("suggestion_mode", ["similar", "balanced"]);
export const tokenPurposeEnum = pgEnum("token_purpose", ["verify_email", "reset_password"]);

// ---------- 帳號 ----------

export const users = pgTable("users", {
  id: id(),
  nickname: text("nickname"),
  selfLevel: smallint("self_level"), // 1–18
  sex: sexEnum("sex"),
  personalCode: text("personal_code").notNull().unique(),
  avatarUrl: text("avatar_url"),
  realName: text("real_name"),
  realNameVisibility: visibilityEnum("real_name_visibility").notNull().default("group_staff"),
  phone: text("phone"),
  email: text("email"),
  birthday: date("birthday"),
  birthdayVisibility: visibilityEnum("birthday_visibility").notNull().default("private"),
  ageVisibility: visibilityEnum("age_visibility").notNull().default("private"),
  yearsPlaying: smallint("years_playing"),
  positions: text("positions"),
  homeArea: text("home_area"),
  platformRole: platformRoleEnum("platform_role"),
  // { [notificationType]: { inApp?: boolean, line?: boolean } }
  notificationPrefs: jsonb("notification_prefs").$type<Record<string, { line?: boolean }>>().notNull().default({}),
  lineUserId: text("line_user_id"), // LINE Messaging API 推播對象
  termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
  deletionRequestedAt: timestamp("deletion_requested_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const authIdentities = pgTable(
  "auth_identities",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    provider: providerEnum("provider").notNull(),
    // credentials 用小寫 email 當作 account id
    providerAccountId: text("provider_account_id").notNull(),
    email: text("email"),
    passwordHash: text("password_hash"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("auth_identities_provider_account").on(t.provider, t.providerAccountId),
    index("auth_identities_email").on(sql`lower(${t.email})`),
    index("auth_identities_user").on(t.userId),
  ],
);

export const emailTokens = pgTable("email_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  identityId: uuid("identity_id").notNull().references(() => authIdentities.id, { onDelete: "cascade" }),
  purpose: tokenPurposeEnum("purpose").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

// 刪除帳號後保留的登入帳號加密指紋，僅用於接回信用紀錄，一年後刪除
export const identityFingerprints = pgTable("identity_fingerprints", {
  fingerprint: text("fingerprint").primaryKey(),
  formerUserId: uuid("former_user_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

// ---------- 團 ----------

export const groups = pgTable("groups", {
  id: id(),
  name: text("name").notNull(),
  intro: text("intro"),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  pendingOwnerId: uuid("pending_owner_id").references(() => users.id),
  visibility: groupVisibilityEnum("visibility").notNull().default("public"),
  contactInfo: text("contact_info"),
  shuttleInfo: text("shuttle_info"),
  isAdhoc: boolean("is_adhoc").notNull().default(false), // 臨時揪團
  inviteToken: text("invite_token").unique(),
  inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }),
  inviteMaxUses: integer("invite_max_uses"),
  inviteUses: integer("invite_uses").notNull().default(0),
  boardQueueSize: smallint("board_queue_size").notNull().default(4), // 預排區組數
  // 成員自己報到：開打前幾分鐘開放；null 表示隨時（幹部代為簽到不受限）
  checkInOpensMinutes: smallint("check_in_opens_minutes").default(60),
  suggestionMode: suggestionModeEnum("suggestion_mode").notNull().default("similar"),
  // 第二期以後的進階設定（轉正規則、汰除、顏色標籤、Rank…）
  advanced: jsonb("advanced").$type<Record<string, unknown>>().notNull().default({}),
  dissolvedAt: timestamp("dissolved_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const groupMembers = pgTable(
  "group_members",
  {
    id: id(),
    groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: memberRoleEnum("role").notNull().default("external"),
    permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
    groupLevel: smallint("group_level"),
    // 已不使用：收費改由固定時段管理（固定成員＝不需單次收費、已繳至統一設在時段上）。之後的 migration 再刪
    billing: billingEnum("billing").notNull().default("per_session"),
    paidUntil: date("paid_until"),
    ownerNote: text("owner_note"),
    attendanceCount: integer("attendance_count").notNull().default(0),
    joinedAt: createdAt(),
  },
  (t) => [uniqueIndex("group_members_group_user").on(t.groupId, t.userId), index("group_members_user").on(t.userId)],
);

export const venues = pgTable("venues", {
  id: id(),
  name: text("name").notNull(),
  address: text("address"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  // PostGIS 點（WGS84）；第二期地圖搜尋用 location::geography 算距離
  location: geometry("location", { type: "point", mode: "xy", srid: 4326 }),
  createdAt: createdAt(),
});

export const schedules = pgTable(
  "schedules",
  {
    id: id(),
    groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    venueId: uuid("venue_id").notNull().references(() => venues.id),
    weekday: smallint("weekday").notNull(), // 0=週日
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    courts: smallint("courts").notNull(),
    capacity: smallint("capacity").notNull(),
    // 報名開放：每週幾、幾點；null 表示場次產生後立即開放
    openWeekday: smallint("open_weekday"),
    openTime: time("open_time"),
    // 分批報名：各層級相對開放時間延後幾分鐘 { staff, member, external }
    batchOffsets: jsonb("batch_offsets").$type<{ staff?: number; member?: number; external?: number }>(),
    cancelDeadlineHours: integer("cancel_deadline_hours"),
    waitlistMode: waitlistModeEnum("waitlist_mode").notNull().default("auto"),
    feeType: feeTypeEnum("fee_type").notNull().default("flat"),
    feeAmount: integer("fee_amount"),
    feeMale: integer("fee_male"),
    feeFemale: integer("fee_female"),
    feeCourt: integer("fee_court"), // 均分：場地費總額；自備球：每人場地費
    feeShuttle: integer("fee_shuttle"), // 均分：球費總額
    shuttleCount: smallint("shuttle_count"), // 自備球：每人帶幾顆
    shuttleGrade: text("shuttle_grade"), // 自備球：球的等級，團主自由填
    feeNote: text("fee_note"),
    levelMin: smallint("level_min"),
    levelMax: smallint("level_max"),
    beginnerFriendly: boolean("beginner_friendly").notNull().default(false),
    genderFriendly: boolean("gender_friendly").notNull().default(false),
    // 固定成員（不需單次收費）統一的已繳至日期
    fixedPaidUntil: date("fixed_paid_until"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("schedules_group").on(t.groupId)],
);

export const fixedMembers = pgTable(
  "fixed_members",
  {
    scheduleId: uuid("schedule_id").notNull().references(() => schedules.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.scheduleId, t.userId] })],
);

// ---------- 場次與報名 ----------

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    scheduleId: uuid("schedule_id").references(() => schedules.id, { onDelete: "set null" }), // 加開場次為 null
    venueId: uuid("venue_id").notNull().references(() => venues.id),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    courts: smallint("courts").notNull(),
    capacity: smallint("capacity").notNull(),
    registrationOpensAt: timestamp("registration_opens_at", { withTimezone: true }),
    batchOffsets: jsonb("batch_offsets").$type<{ staff?: number; member?: number; external?: number }>(),
    cancelDeadlineAt: timestamp("cancel_deadline_at", { withTimezone: true }),
    waitlistMode: waitlistModeEnum("waitlist_mode").notNull().default("auto"),
    // 費用在場次產生時記下
    feeType: feeTypeEnum("fee_type").notNull().default("flat"),
    feeAmount: integer("fee_amount"),
    feeMale: integer("fee_male"),
    feeFemale: integer("fee_female"),
    feeCourt: integer("fee_court"), // 均分：場地費總額；自備球：每人場地費
    feeShuttle: integer("fee_shuttle"), // 均分：球費總額
    shuttleCount: smallint("shuttle_count"), // 自備球：每人帶幾顆
    shuttleGrade: text("shuttle_grade"), // 自備球：球的等級，團主自由填
    feeNote: text("fee_note"),
    levelMin: smallint("level_min"),
    levelMax: smallint("level_max"),
    status: sessionStatusEnum("status").notNull().default("scheduled"),
    customized: boolean("customized").notNull().default(false), // 單場調整過，不跟著固定時段更新
    // 單場改過收費方式；沒改過的場次在固定時段改收費時會一起更新（已開始的場次不動）
    feeCustomized: boolean("fee_customized").notNull().default(false),
    boardToken: text("board_token").unique(),
    boardFormat: matchFormatEnum("board_format").notNull().default("doubles"),
    // 白板上場地卡片的排列順序（場號陣列），照球館實際位置排；null 表示 1、2、3…
    courtOrder: smallint("court_order").array(),
    // 白板上場地每排幾面；null 表示依螢幕寬度自動
    courtCols: smallint("court_cols"),
    // 白板上各場地的名稱（依場號排）；球館場號不是 1、2、3 時用，空字串表示用預設「N 號場」
    courtNames: text("court_names").array(),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }), // 結束後清理完成
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("sessions_schedule_start").on(t.scheduleId, t.startsAt),
    index("sessions_group_start").on(t.groupId, t.startsAt),
  ],
);

export const registrations = pgTable(
  "registrations",
  {
    id: id(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    status: registrationStatusEnum("status").notNull(),
    isFixed: boolean("is_fixed").notNull().default(false),
    // 排序依據：進入隊伍（報名）的時間；同時間以 id 決定
    queuedAt: timestamp("queued_at", { withTimezone: true }).notNull().defaultNow(),
    registeredAt: createdAt(),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledLate: boolean("cancelled_late").notNull().default(false),
  },
  (t) => [uniqueIndex("registrations_session_user").on(t.sessionId, t.userId), index("registrations_user").on(t.userId)],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    status: paymentStatusEnum("status").notNull().default("unpaid"),
    amount: integer("amount"),
    method: paymentMethodEnum("method"),
    handledBy: uuid("handled_by").references(() => users.id, { onDelete: "set null" }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    note: text("note"),
    transactionId: text("transaction_id"), // 保留給金流
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("payments_session_user").on(t.sessionId, t.userId)],
);

// 付款狀態修改紀錄
export const paymentEvents = pgTable("payment_events", {
  id: id(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "cascade" }),
  fromStatus: paymentStatusEnum("from_status").notNull(),
  toStatus: paymentStatusEnum("to_status").notNull(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

// ---------- 排點 ----------

export const sessionPlayers = pgTable(
  "session_players",
  {
    id: id(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    guestName: text("guest_name"), // 臨時成員
    state: playerStateEnum("state").notNull().default("active"),
    checkedInAt: createdAt(),
    // 開始等待的時間（簽到、下場、休息回來時更新）
    waitingSince: timestamp("waiting_since", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("session_players_session_user").on(t.sessionId, t.userId), index("session_players_session").on(t.sessionId)],
);

export const matches = pgTable(
  "matches",
  {
    id: id(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    status: matchStatusEnum("status").notNull().default("planned"),
    format: matchFormatEnum("format").notNull().default("doubles"),
    court: smallint("court"), // 進行中與已結束才有
    queueOrder: integer("queue_order"), // 預排順序
    scoreA: smallint("score_a"),
    scoreB: smallint("score_b"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    // 自動上場後可撤回：記下它原本在預排區的位置
    autoStarted: boolean("auto_started").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("matches_session").on(t.sessionId, t.status)],
);

export const matchPlayers = pgTable(
  "match_players",
  {
    matchId: uuid("match_id").notNull().references(() => matches.id, { onDelete: "cascade" }),
    sessionPlayerId: uuid("session_player_id").notNull().references(() => sessionPlayers.id, { onDelete: "cascade" }),
    team: smallint("team").notNull(), // 1 或 2
    slot: smallint("slot").notNull(), // 隊內位置 0/1
  },
  (t) => [primaryKey({ columns: [t.matchId, t.team, t.slot] }), index("match_players_player").on(t.sessionPlayerId)],
);

// ---------- 通知與平台 ----------

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user").on(t.userId, t.createdAt)],
);

// LINE 每月用量（month 格式 YYYY-MM）
export const lineUsage = pgTable("line_usage", {
  month: text("month").primaryKey(),
  sent: integer("sent").notNull().default(0),
});

// 開團邀請碼（第一期只有持碼的人能開團）
export const groupCreationCodes = pgTable("group_creation_codes", {
  code: text("code").primaryKey(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  usedBy: uuid("used_by").references(() => users.id, { onDelete: "set null" }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export type User = typeof users.$inferSelect;
export type Group = typeof groups.$inferSelect;
export type GroupMember = typeof groupMembers.$inferSelect;
export type Schedule = typeof schedules.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Registration = typeof registrations.$inferSelect;
export type Match = typeof matches.$inferSelect;
export type SessionPlayer = typeof sessionPlayers.$inferSelect;
