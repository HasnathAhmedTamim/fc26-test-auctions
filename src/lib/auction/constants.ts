// Settings keys/defaults live in runtime-settings.mjs (shared with the socket server).
export {
  AUCTION_ROUND_TIME_KEY,
  BID_INCREMENT_KEY,
  BID_COOLDOWN_KEY,
  DEFAULT_AUCTION_SETTINGS,
} from "@/lib/auction/runtime-settings.mjs";

export const AUCTION_SOCKET_EVENTS = {
  JOIN: "auction:join",
  BID: "auction:bid",
  START: "auction:start",
  PAUSE: "auction:pause",
  SOLD_NOW: "auction:sold-now",
  SET_PLAYER: "auction:set-player",
  OPT_OUT: "auction:opt-out",
  SKIP: "auction:skip",
  STATE: "auction:state",
  NEW_BID: "auction:new-bid",
  BID_UPDATED: "auction:bid-updated",
  STARTED: "auction:started",
  PAUSED: "auction:paused",
  TIMER_TICK: "auction:timer-tick",
  PLAYER_SET: "auction:player-set",
  SOLD: "auction:sold",
  NO_BID: "auction:no-bid",
  SKIPPED: "auction:skipped",
  YOU_OPTED_OUT: "auction:you-opted-out",
  USER_OPTED_OUT: "auction:user-opted-out",
  AUTO_PAUSED: "auction:auto-paused",
  USER_JOINED: "auction:user-joined",
  ERROR: "auction:error",
} as const;

/** Room statuses considered active for dashboards/priority room selection. */
export const ACTIVE_ROOM_STATUSES = ["live", "waiting", "sold", "paused", "settling"];
