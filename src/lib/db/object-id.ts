import { toObjectId as sharedToObjectId } from "@/lib/db/shared.mjs";

export function toObjectId(value: string) {
  return sharedToObjectId(value);
}
