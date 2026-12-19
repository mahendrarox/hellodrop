// Legacy public offer only. Chicago is UTC−06:00 on this date.
export const DROP1_END = Date.parse("2026-12-17T20:00:00-06:00");
export const endedAt = (now: number) => !Number.isSafeInteger(now) || now >= DROP1_END;
export const TIME_HEADER = "X-HelloDrop-Server-Ms";
