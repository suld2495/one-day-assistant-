import { z } from "zod";
import { plus } from "../time";
import { color } from "../model";
const start = z.number().int().min(0).max(1439),
  title = z.string().trim().min(1).max(180);
export const scheduleInput = z.object({
  text: z.string().trim().min(1).max(600),
  day: z.iso.date(),
  defaultStart: start,
});
export const scheduleOutput = z.object({
  items: z
    .array(
      z.object({
        title,
        date: z.iso.date(),
        startMin: start,
        durationMin: z.number().int().min(1).max(1440),
        color,
      }),
    )
    .length(1),
});
export const commandInput = scheduleInput
  .omit({ defaultStart: true })
  .extend({ items: z.array(z.object({ id: z.uuid(), title })).max(200) });
export const commandOutput = z.object({
  keepIds: z.array(z.uuid()),
  uncheckIds: z.array(z.uuid()),
  moves: z.array(
    z.discriminatedUnion("action", [
      z.object({ id: z.uuid(), action: z.literal("defer_week") }),
      z.object({
        id: z.uuid(),
        action: z.literal("move_datetime"),
        date: z.iso.date(),
        startMin: start,
      }),
    ]),
  ),
});
function readTime(text: string) {
  const m = text.match(
    /(?:(오전|오후|아침|저녁)\s*)?(\d{1,2})(?:시(?!간)(?:\s*(\d{1,2})분)?|:(\d{2}))/,
  );
  if (!m) return null;
  const n = Number(m[2]),
    minute = Number(m[3] || m[4] || 0);
  if (n > 23 || minute > 59 || (m[1] && n > 12)) return null;
  const h = m[1] ? (n % 12) + (/오후|저녁/.test(m[1]) ? 12 : 0) : n;
  return { part: m[0], start: h * 60 + minute };
}
function readDate(text: string, day: string) {
  const iso = text.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  return iso && z.iso.date().safeParse(iso).success
    ? iso
    : plus(day, text.includes("모레") ? 2 : text.includes("내일") ? 1 : 0);
}
export function parseSchedule(i: z.infer<typeof scheduleInput>) {
  const time = readTime(i.text),
    date = readDate(i.text, i.day);
  let rest = i.text
    .replace(time?.part || "", "")
    .replace(/오늘|내일|모레|\d{4}-\d{2}-\d{2}/, "");
  const span = rest.match(/(\d+)\s*시간(?:\s*(\d+)\s*분)?|(\d+)\s*분/);
  const n = span
    ? Number(span[1] || 0) * 60 + Number(span[2] || span[3] || 0)
    : 60;
  if (span) rest = rest.replace(span[0], "");
  const startMin = time?.start ?? i.defaultStart;
  return {
    items: [
      {
        title: (rest.trim() || "새 일정").slice(0, 180),
        date,
        startMin,
        durationMin: Math.min(1440 - startMin, Math.max(1, n)),
        color: "gold" as const,
      },
    ],
  };
}
export function parseCommand(
  i: z.infer<typeof commandInput>,
): z.infer<typeof commandOutput> {
  const { text, items, day } = i,
    keepIds: string[] = [],
    uncheckIds: string[] = [],
    moves: z.infer<typeof commandOutput>["moves"] = [];
  const mentions = (clause: string, t: string) =>
    clause.includes(t) ||
    t.split(/[\s·()]+/).some((w) => w.length >= 2 && clause.includes(w));
  const only = text.match(/^(.+?)만\s*(?:남|하고)/);
  if (only && items.some((b) => mentions(only[1], b.title)))
    for (const b of items)
      (mentions(only[1], b.title) ? keepIds : uncheckIds).push(b.id);
  for (const clause of text.split(/남기고|[,;]|그리고|옮기고/)) {
    for (const b of items.filter((b) => mentions(clause, b.title))) {
      if (/내일|모레|\d{4}-\d{2}-\d{2}/.test(clause))
        moves.push({
          id: b.id,
          action: "move_datetime",
          date: readDate(clause, day),
          startMin: readTime(clause)?.start ?? 600,
        });
      else if (/보류|목록/.test(clause))
        moves.push({ id: b.id, action: "defer_week" });
      else if (/제외|빼기|빼줘/.test(clause)) uncheckIds.push(b.id);
    }
  }
  if (/전부 비우|모두 비우/.test(text))
    uncheckIds.push(...items.map((b) => b.id));
  return {
    keepIds: [...new Set(keepIds)],
    uncheckIds: [...new Set(uncheckIds)],
    moves,
  };
}
