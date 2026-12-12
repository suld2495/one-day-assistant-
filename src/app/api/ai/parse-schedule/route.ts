import { handleAI } from "@/lib/ai/handler";
export const POST = (request: Request) => handleAI(request, "schedule");
