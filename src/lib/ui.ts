import { create } from "zustand";
import { type Block, type Favorite, type Rule, type Task } from "./model";
export type Modal =
  | { kind: "compose"; date: string; start?: number; length?: number }
  | {
      kind: "add";
      date: string;
      start: number;
      weekly: boolean;
      suggestTime?: boolean;
      length?: number;
      title?: string;
    }
  | { kind: "favorite"; item?: Favorite }
  | { kind: "rule"; item?: Rule }
  | { kind: "record"; block: Block }
  | { kind: "detail"; block: Block }
  | { kind: "pastTimer"; block: Block; next?: Block; fromNow?: boolean }
  | { kind: "completeEnd"; block: Block; finishTask?: boolean }
  | { kind: "goal"; item?: Task }
  | {
      kind: "complete";
      block: Block;
      original: Block;
      next?: Block;
      shifted: { before: Block; after: Block }[];
    }
  | { kind: "sudden" | "evening" | "task" | "hours" | "key" };
export const useUI = create<{
  modal: Modal | null;
  open: (m: Modal | null) => void;
}>((set) => ({ modal: null, open: (modal) => set({ modal }) }));
