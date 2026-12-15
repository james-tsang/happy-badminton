import { z } from "zod";

// 排點 API 的輸入驗證（對外的 endpoint，不信任前端）
const uuid = z.uuid();
const slot = z.object({ matchId: uuid, team: z.number().int().min(1).max(2), slot: z.number().int().min(0).max(1) });
const score = z.number().int().min(0).max(99).nullable();

export const boardOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("checkIn"), userId: uuid.optional() }),
  z.object({ op: z.literal("addGuest"), name: z.string().max(40) }),
  z.object({ op: z.literal("addByCode"), code: z.string().max(12) }),
  z.object({ op: z.literal("setState"), playerId: uuid, state: z.enum(["active", "resting", "left"]) }),
  z.object({
    op: z.literal("move"),
    playerId: uuid,
    from: slot.optional(),
    to: z.discriminatedUnion("kind", [slot.extend({ kind: z.literal("slot") }), z.object({ kind: z.literal("pool") }), z.object({ kind: z.literal("newGroup") })]),
  }),
  z.object({ op: z.literal("newGroup") }),
  z.object({ op: z.literal("deleteGroup"), matchId: uuid }),
  z.object({ op: z.literal("reorder"), matchId: uuid, toIndex: z.number().int().min(0).max(100) }),
  z.object({ op: z.literal("start"), matchId: uuid, court: z.number().int().min(1).max(50).optional() }),
  z.object({ op: z.literal("moveCourt"), matchId: uuid, court: z.number().int().min(1).max(50) }),
  z.object({ op: z.literal("undoAutoStart"), matchId: uuid }),
  z.object({ op: z.literal("backToQueue"), matchId: uuid }),
  z.object({ op: z.literal("finish"), matchId: uuid, scoreA: score.optional(), scoreB: score.optional() }),
  z.object({ op: z.literal("score"), matchId: uuid, scoreA: score, scoreB: score }),
  z.object({ op: z.literal("autoFill") }),
  z.object({ op: z.literal("format"), format: z.enum(["doubles", "singles"]) }),
  z.object({ op: z.literal("removePlayer"), playerId: uuid }),
  z.object({ op: z.literal("courtNames"), names: z.array(z.string().max(20)).max(50) }),
  z.object({ op: z.literal("courtCols"), cols: z.number().int().min(1).max(6).nullable() }),
  z.object({ op: z.literal("courtOrder"), order: z.array(z.number().int().min(1).max(50)).max(50) }),
]);
