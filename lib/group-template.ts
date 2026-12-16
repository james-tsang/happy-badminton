import type { Group } from "@/db/schema";
import type { ScheduleDefaults } from "@/components/ScheduleFields";

/**
 * 開團範例：一鍵填入常見的設定，團主再照自己的情況改。
 * 數字取一般社區羽球團的常見值。
 */
export const GROUP_TEMPLATE: { group: Partial<Group>; schedule: ScheduleDefaults } = {
  group: {
    name: "週六午後羽球團",
    intro: "每週六下午固定打球，程度中階為主，歡迎新朋友一起來！\n固定成員季繳，臨打每次付費。請自備球拍，球由團上準備。",
    visibility: "public",
    contactInfo: "",
  },
  schedule: {
    venueName: "XX 運動中心 羽球場",
    venueAddress: "",
    weekday: 6,
    startTime: "14:00",
    endTime: "17:00",
    courts: 3,
    capacity: 18,
    feeType: "flat",
    feeAmount: 250,
    openWeekday: 3,
    openTime: "21:00",
    batchOffsets: { staff: 0, member: 0, external: 12 * 60 },
    cancelDeadlineHours: 24,
    waitlistMode: "auto",
    levelMin: 5,
    levelMax: 12,
    beginnerFriendly: false,
    genderFriendly: true,
  },
};
